# Phase 4: AI monitoring (setup)

1. Extract the zip over your project (choose Replace).
2. Download the two browser models. In PowerShell:

    cd D:\CAPSTONE_PROJECT\examguard\frontend
    mkdir public\models
    Invoke-WebRequest -Uri "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" -OutFile public\models\face_landmarker.task
    Invoke-WebRequest -Uri "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite" -OutFile public\models\efficientdet_lite0.tflite

3. Restart both servers (Ctrl+C, then run them again). New database tables are created automatically.

## Try it
1. Student: enter an exam code. On the verification page, turn your head to one side, then the other, then look straight. The photo is checked automatically.
2. During the exam a small camera box shows in the corner with "Monitoring active".
3. Faculty (another browser or a private window): Faculty Dashboard, then Live monitoring.
4. Student: leave the camera view for 6 seconds, look sideways for 5 seconds, or hold a phone or book in view for about 8 seconds.
5. Faculty: alerts appear within a few seconds. Try Dismiss, Mark reviewed, Confirm violation.
6. Close the student tab: after about 20 seconds a "Monitoring lost" alert appears.

## Starting rules (backend\app\monitor.py, RULES)
Face missing 5 s, second person 3 s, looking away 4 s or 5 times in a minute, phone or book in 6 of the last 10 checks, same alert at most once a minute.
