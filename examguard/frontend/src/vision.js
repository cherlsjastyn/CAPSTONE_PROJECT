// Loads the two MediaPipe models once. They run inside the browser, so video never leaves the device.
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
let loading;

export function loadVision() {
  if (!loading) {
    loading = (async () => {
      const v = await import(/* @vite-ignore */ MP + "/vision_bundle.mjs");
      const files = await v.FilesetResolver.forVisionTasks(MP + "/wasm");
      const face = await v.FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/models/face_landmarker.task" },
        runningMode: "VIDEO", numFaces: 3,
        outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
      });
      const objects = await v.ObjectDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/models/efficientdet_lite0.tflite" },
        runningMode: "VIDEO", scoreThreshold: 0.4, maxResults: 10,
        categoryAllowlist: ["cell phone", "book", "person"],
      });
      return { face, objects };
    })();
    loading.catch(() => { loading = null; });   // allow a retry after a failure
  }
  return loading;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// face count, head angles (degrees) and how far the eyes look sideways (0 to 1)
export function readFace(r) {
  const m = r.facialTransformationMatrixes?.[0]?.data;
  const b = {};
  (r.faceBlendshapes?.[0]?.categories || []).forEach((c) => { b[c.categoryName] = c.score; });
  const left = ((b.eyeLookOutLeft || 0) + (b.eyeLookInRight || 0)) / 2;
  const right = ((b.eyeLookInLeft || 0) + (b.eyeLookOutRight || 0)) / 2;
  return {
    n: r.faceLandmarks.length,
    yaw: m ? (Math.asin(clamp(-m[2], -1, 1)) * 180) / Math.PI : 0,
    pitch: m ? (Math.atan2(m[6], m[10]) * 180) / Math.PI : 0,
    eyes: Math.max(left, right),
  };
}

// difference between two angles, wrapped to -180..180
export const angleDiff = (a, b) => { let x = a - b; while (x > 180) x -= 360; while (x < -180) x += 360; return x; };
export const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
