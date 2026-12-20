# Downloads the two face models (about 40 MB) into backend\models
import urllib.request
from pathlib import Path

BASE = "https://github.com/opencv/opencv_zoo/raw/main/models/"
FILES = {
    "face_detection_yunet_2023mar.onnx": BASE + "face_detection_yunet/face_detection_yunet_2023mar.onnx",
    "face_recognition_sface_2021dec.onnx": BASE + "face_recognition_sface/face_recognition_sface_2021dec.onnx",
}
folder = Path(__file__).parent / "models"
folder.mkdir(exist_ok=True)
for name, url in FILES.items():
    target = folder / name
    print("Downloading", name, "...")
    urllib.request.urlretrieve(url, target)
    size = target.stat().st_size
    if size < 100_000:
        raise SystemExit(f"{name} is only {size} bytes, so the download failed")
    print("  ok,", size // 1024, "KB")
