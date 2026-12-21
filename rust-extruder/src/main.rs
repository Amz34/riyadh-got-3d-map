use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize)]
struct GeoJsonCollection {
    metadata: ZoneMetadata,
    features: Vec<GeoFeature>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
struct ZoneMetadata {
    zone: String,
    name: String,
    bbox: [f64; 4],
    center: [f64; 2],
    building_count: usize,
    max_height_m: f64,
}

#[derive(Debug, Deserialize)]
struct GeoFeature {
    properties: FeatureProps,
    geometry: Geometry,
}

#[derive(Debug, Deserialize)]
struct FeatureProps {
    osm_id: i64,
    #[serde(default)]
    name: String,
    #[serde(default)]
    building: String,
    area_m2: f64,
    cx: f64,
    cy: f64,
    dist_m: f64,
    height_m: f64,
}

#[derive(Debug, Deserialize)]
struct Geometry {
    coordinates: Vec<Vec<[f64; 2]>>,
}

#[derive(Debug, Serialize)]
struct PackedBuilding {
    id: i64,
    #[serde(skip_serializing_if = "String::is_empty")]
    n: String,
    t: String,
    h: f64,
    d: f64,
    /// Normalized wave start [0.0..0.75] for GoT rise-from-ground animation
    s: f64,
    /// Local metric footprint ring [[x, z], ...] rounded to 0.1m
    p: Vec<[f64; 2]>,
}

#[derive(Debug, Serialize)]
struct PackedDistrict {
    metadata: ZoneMetadata,
    stats: ExtrusionStats,
    buildings: Vec<PackedBuilding>,
}

#[derive(Debug, Serialize)]
struct ExtrusionStats {
    packed_count: usize,
    total_volume_m3: f64,
    avg_height_m: f64,
    max_height_m: f64,
    max_dist_m: f64,
}

fn latlon_to_local(lat: f64, lon: f64, clat: f64, clon: f64) -> [f64; 2] {
    let lat_m = 111_320.0;
    let lon_m = 111_320.0 * clat.to_radians().cos();
    let x = ((lon - clon) * lon_m * 10.0).round() / 10.0;
    let z = -((lat - clat) * lat_m * 10.0).round() / 10.0; // North = -Z in Three.js
    [x, z]
}

fn pack_collection(col: &GeoJsonCollection) -> PackedDistrict {
    let clat = col.metadata.center[0];
    let clon = col.metadata.center[1];
    let max_dist = col
        .features
        .iter()
        .map(|f| f.properties.dist_m)
        .fold(1.0_f64, f64::max);

    let mut buildings = Vec::with_capacity(col.features.len());
    let mut total_vol = 0.0_f64;
    let mut sum_h = 0.0_f64;
    let mut max_h = 0.0_f64;

    for feat in &col.features {
        if let Some(ring) = feat.geometry.coordinates.first() {
            if ring.len() < 4 {
                continue;
            }
            let pts: Vec<[f64; 2]> = ring[..ring.len() - 1]
                .iter()
                .map(|c| latlon_to_local(c[1], c[0], clat, clon))
                .collect();
            let h = (feat.properties.height_m * 10.0).round() / 10.0;
            let d = (feat.properties.dist_m * 10.0).round() / 10.0;
            let s = ((feat.properties.dist_m / max_dist) * 0.68 * 1000.0).round() / 1000.0;

            total_vol += feat.properties.area_m2 * h;
            sum_h += h;
            if h > max_h {
                max_h = h;
            }

            buildings.push(PackedBuilding {
                id: feat.properties.osm_id,
                n: feat.properties.name.clone(),
                t: feat.properties.building.clone(),
                h,
                d,
                s,
                p: pts,
            });
        }
    }

    let count = buildings.len();
    let avg_h = if count > 0 {
        ((sum_h / count as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };

    PackedDistrict {
        metadata: col.metadata.clone(),
        stats: ExtrusionStats {
            packed_count: count,
            total_volume_m3: total_vol.round(),
            avg_height_m: avg_h,
            max_height_m: max_h,
            max_dist_m: max_dist.round(),
        },
        buildings,
    }
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("Usage: riyadh-osm-extrude <input.geojson> <output.json>");
        std::process::exit(1);
    }
    let in_path = Path::new(&args[1]);
    let out_path = Path::new(&args[2]);

    let raw = fs::read_to_string(in_path).expect("failed to read input geojson");
    let col: GeoJsonCollection = serde_json::from_str(&raw).expect("failed to parse geojson");
    let packed = pack_collection(&col);

    let out_json = serde_json::to_string(&packed).expect("failed to serialize packed mesh");
    fs::write(out_path, out_json).expect("failed to write output json");

    // Also emit compact little-endian Float32 binary summary buffer (.bin) for high-scale WebWorker streaming
    if args.iter().any(|a| a == "--binary") {
        let bin_path = out_path.with_extension("bin");
        let mut buf: Vec<u8> = Vec::with_capacity(packed.buildings.len() * 16 + 4);
        buf.extend_from_slice(&(packed.buildings.len() as u32).to_le_bytes());
        for b in &packed.buildings {
            let cx = b.p.first().map(|p| p[0] as f32).unwrap_or(0.0);
            let cz = b.p.first().map(|p| p[1] as f32).unwrap_or(0.0);
            buf.extend_from_slice(&cx.to_le_bytes());
            buf.extend_from_slice(&cz.to_le_bytes());
            buf.extend_from_slice(&(b.h as f32).to_le_bytes());
            buf.extend_from_slice(&(b.s as f32).to_le_bytes());
        }
        fs::write(&bin_path, &buf).expect("failed to write binary buffer");
    }

    println!(
        "[rust-extruder] {} -> {} ({} buildings, vol {:.0} m^3, max_h {:.1}m)",
        col.metadata.zone,
        out_path.display(),
        packed.stats.packed_count,
        packed.stats.total_volume_m3,
        packed.stats.max_height_m
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_local_projection_origin() {
        let pt = latlon_to_local(24.765, 46.640, 24.765, 46.640);
        assert_eq!(pt, [0.0, 0.0]);
    }
}
