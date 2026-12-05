//! EXIF 메타데이터 읽기 전담 모듈입니다.
//!
//! 카메라 정보, 촬영 날짜, GPS 좌표와 방향(Orientation)을 읽습니다.
//! 읽을 수 없는 파일은 전부 None으로 돌려줍니다. (패널에 표시하지 않음)

use std::fs::File;
use std::io::BufReader;
use std::path::Path;

use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExifInfo {
    pub camera: Option<String>,
    pub date_time: Option<String>,
    pub gps_latitude: Option<f64>,
    pub gps_longitude: Option<f64>,
    pub orientation: Option<u16>,
}

fn read_exif(path: &Path) -> Option<exif::Exif> {
    let file = File::open(path).ok()?;
    exif::Reader::new()
        .read_from_container(&mut BufReader::new(file))
        .ok()
}

fn ascii_field(exif_data: &exif::Exif, tag: exif::Tag) -> Option<String> {
    let field = exif_data.get_field(tag, exif::In::PRIMARY)?;
    match &field.value {
        exif::Value::Ascii(values) => {
            let flattened_bytes: Vec<u8> = values.iter().flatten().copied().collect();
            let text = String::from_utf8_lossy(&flattened_bytes)
                .trim_matches('\0')
                .trim()
                .to_string();
            if text.is_empty() {
                None
            } else {
                Some(text)
            }
        }
        _ => None,
    }
}

fn orientation_value(value: &exif::Value) -> Option<u16> {
    match value {
        exif::Value::Short(values) => values.first().copied(),
        exif::Value::Long(values) => values.first().and_then(|number| u16::try_from(*number).ok()),
        _ => None,
    }
}

/// EXIF 방향 값으로 이미지를 회전/반전하는 방법을 돌려줍니다.
pub fn read_orientation(path: &Path) -> Option<image::metadata::Orientation> {
    let exif_data = read_exif(path)?;
    let field = exif_data.get_field(exif::Tag::Orientation, exif::In::PRIMARY)?;
    let orientation_number = orientation_value(&field.value)?;
    let orientation_byte = u8::try_from(orientation_number).ok()?;
    image::metadata::Orientation::from_exif(orientation_byte)
}

fn gps_coordinate(
    exif_data: &exif::Exif,
    coordinate_tag: exif::Tag,
    reference_tag: exif::Tag,
    negative_reference: &str,
) -> Option<f64> {
    let field = exif_data.get_field(coordinate_tag, exif::In::PRIMARY)?;
    let exif::Value::Rational(values) = &field.value else {
        return None;
    };
    if values.len() < 3 {
        return None;
    }

    let to_float = |ratio: &exif::Rational| {
        if ratio.denom == 0 {
            0.0
        } else {
            ratio.num as f64 / ratio.denom as f64
        }
    };

    let decimal_degrees =
        to_float(&values[0]) + to_float(&values[1]) / 60.0 + to_float(&values[2]) / 3600.0;
    let reference = ascii_field(exif_data, reference_tag)?;
    if reference == negative_reference {
        Some(-decimal_degrees)
    } else {
        Some(decimal_degrees)
    }
}

fn camera_name(exif_data: &exif::Exif) -> Option<String> {
    let make = ascii_field(exif_data, exif::Tag::Make);
    let model = ascii_field(exif_data, exif::Tag::Model);

    match (make, model) {
        (Some(make), Some(model)) => {
            if model.to_lowercase().starts_with(&make.to_lowercase()) {
                Some(model)
            } else {
                Some(format!("{make} {model}"))
            }
        }
        (Some(make), None) => Some(make),
        (None, Some(model)) => Some(model),
        (None, None) => None,
    }
}

/// 파일의 EXIF 정보를 읽어 패널 표시용 구조체로 돌려줍니다.
pub fn read_exif_info(path: &Path) -> ExifInfo {
    let Some(exif_data) = read_exif(path) else {
        return ExifInfo::default();
    };

    ExifInfo {
        camera: camera_name(&exif_data),
        date_time: ascii_field(&exif_data, exif::Tag::DateTimeOriginal)
            .or_else(|| ascii_field(&exif_data, exif::Tag::DateTime)),
        gps_latitude: gps_coordinate(
            &exif_data,
            exif::Tag::GPSLatitude,
            exif::Tag::GPSLatitudeRef,
            "S",
        ),
        gps_longitude: gps_coordinate(
            &exif_data,
            exif::Tag::GPSLongitude,
            exif::Tag::GPSLongitudeRef,
            "W",
        ),
        orientation: exif_data
            .get_field(exif::Tag::Orientation, exif::In::PRIMARY)
            .and_then(|field| orientation_value(&field.value)),
    }
}
