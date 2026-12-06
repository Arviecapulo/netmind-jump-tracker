const videoElement = document.getElementById('video');
const canvasElement = document.getElementById('canvas');
const canvasCtx = canvasElement.getContext('2d');

const statusText = document.getElementById('status');
const statusDot = document.getElementById('statusDot');
const jumpCountText = document.getElementById('jumpCount');
const liveAirTimeText = document.getElementById('liveAirTime');
const lastJumpCmText = document.getElementById('lastJumpCm');
const bestJumpCmText = document.getElementById('bestJumpCm');
const calibrateBtn = document.getElementById('calibrateBtn');
const switchCamBtn = document.getElementById('switchCamBtn');
const resetBtn = document.getElementById('resetBtn');
const historyList = document.getElementById('historyList');

const cameraOverlay = document.getElementById('cameraOverlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlayText = document.getElementById('overlayText');

let floorBaselineY = null;
let currentFeetY = null;
let isAirborne = false;
let takeoffTimestamp = 0;

let jumpCount = 0;
let bestJumpCm = 0;
let currentFacingMode = 'environment'; // Rear camera default on mobile
let activeStream = null;

const FOOT_LIFTOFF_THRESHOLD = 22;
const LANDING_TOLERANCE = 10;

function updateStatus(text, state) {
  statusText.textContent = text;
  statusDot.className = 'dot';
  if (state === 'grounded') statusDot.classList.add('grounded');
  if (state === 'airborne') statusDot.classList.add('airborne');
}

function calculateJumpHeightCm(flightTimeSeconds) {
  const g = 9.81;
  const heightMeters = 0.125 * g * Math.pow(flightTimeSeconds, 2);
  return heightMeters * 100;
}

function addHistoryItem(jumpNum, heightCm, airTimeMs) {
  if (jumpNum === 1) {
    historyList.innerHTML = '';
  }
  const li = document.createElement('li');
  li.innerHTML = `<span>Jump #${jumpNum} (${airTimeMs} ms)</span> <strong>${heightCm.toFixed(1)} cm</strong>`;
  historyList.prepend(li);
}

calibrateBtn.addEventListener('click', () => {
  if (currentFeetY !== null) {
    floorBaselineY = currentFeetY;
    isAirborne = false;
    liveAirTimeText.textContent = '0';
    updateStatus('Grounded (Standby)', 'grounded');
  } else {
    alert('Feet not detected yet. Step back until both feet are clearly visible in the camera frame.');
  }
});

switchCamBtn.addEventListener('click', () => {
  currentFacingMode = currentFacingMode === 'environment' ? 'user' : 'environment';
  floorBaselineY = null;
  startCameraStream();
});

resetBtn.addEventListener('click', () => {
  jumpCount = 0;
  bestJumpCm = 0;
  isAirborne = false;
  jumpCountText.textContent = '0';
  liveAirTimeText.textContent = '0';
  lastJumpCmText.textContent = '0.0';
  bestJumpCmText.textContent = '0.0';
  historyList.innerHTML = '<li>Standby — jump to record data.</li>';
  if (floorBaselineY !== null) {
    updateStatus('Grounded (Standby)', 'grounded');
  }
});

function onResults(results) {
  cameraOverlay.classList.add('hidden');

  canvasCtx.save();
  canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
  canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

  if (results.poseLandmarks) {
    const leftAnkle = results.poseLandmarks[27];
    const rightAnkle = results.poseLandmarks[28];
    const leftHeel = results.poseLandmarks[29];
    const rightHeel = results.poseLandmarks[30];

    const feetVisible =
      leftAnkle.visibility > 0.65 &&
      rightAnkle.visibility > 0.65 &&
      leftHeel.visibility > 0.65 &&
      rightHeel.visibility > 0.65;

    if (!feetVisible) {
      updateStatus('Both feet not visible!', 'warning');
      canvasCtx.restore();
      return;
    }

    const leftFootX = ((leftAnkle.x + leftHeel.x) / 2) * canvasElement.width;
    const leftFootY = ((leftAnkle.y + leftHeel.y) / 2) * canvasElement.height;

    const rightFootX = ((rightAnkle.x + rightHeel.x) / 2) * canvasElement.width;
    const rightFootY = ((rightAnkle.y + rightHeel.y) / 2) * canvasElement.height;

    const avgFeetY = (leftFootY + rightFootY) / 2;
    currentFeetY = avgFeetY;

    if (floorBaselineY === null) {
      floorBaselineY = avgFeetY;
      updateStatus('Grounded (Standby)', 'grounded');
    }

    canvasCtx.save();
    canvasCtx.setLineDash([8, 6]);
    canvasCtx.strokeStyle = isAirborne ? '#00f5d4' : 'rgba(239, 68, 68, 0.9)';
    canvasCtx.lineWidth = 2;
    canvasCtx.beginPath();
    canvasCtx.moveTo(0, floorBaselineY);
    canvasCtx.lineTo(canvasElement.width, floorBaselineY);
    canvasCtx.stroke();
    canvasCtx.restore();

    canvasCtx.fillStyle = isAirborne ? '#00f5d4' : '#ef4444';
    canvasCtx.font = 'bold 12px Inter, sans-serif';
    canvasCtx.fillText('FLOOR CONTACT LINE', 12, floorBaselineY - 6);

    const leftLift = floorBaselineY - leftFootY;
    const rightLift = floorBaselineY - rightFootY;
    const bothFeetAirborne = leftLift > FOOT_LIFTOFF_THRESHOLD && rightLift > FOOT_LIFTOFF_THRESHOLD;

    const footColor = bothFeetAirborne ? '#00f5d4' : '#6b7280';
    [
      { x: leftFootX, y: leftFootY },
      { x: rightFootX, y: rightFootY }
    ].forEach((foot) => {
      canvasCtx.fillStyle = footColor;
      canvasCtx.beginPath();
      canvasCtx.arc(foot.x, foot.y, 8, 0, 2 * Math.PI);
      canvasCtx.fill();

      if (bothFeetAirborne) {
        canvasCtx.strokeStyle = '#00f5d4';
        canvasCtx.lineWidth = 3;
        canvasCtx.beginPath();
        canvasCtx.moveTo(foot.x, floorBaselineY);
        canvasCtx.lineTo(foot.x, foot.y);
        canvasCtx.stroke();
      }
    });

    if (bothFeetAirborne) {
      if (!isAirborne) {
        isAirborne = true;
        takeoffTimestamp = performance.now();
        updateStatus('AIRBORNE (Recording...)', 'airborne');
      }

      const currentAirMs = Math.round(performance.now() - takeoffTimestamp);
      liveAirTimeText.textContent = currentAirMs;
    } else if (isAirborne && leftLift <= LANDING_TOLERANCE && rightLift <= LANDING_TOLERANCE) {
      isAirborne = false;
      const totalAirSeconds = (performance.now() - takeoffTimestamp) / 1000;
      const totalAirMs = Math.round(totalAirSeconds * 1000);

      if (totalAirMs >= 120) {
        const jumpHeightCm = calculateJumpHeightCm(totalAirSeconds);
        jumpCount++;

        jumpCountText.textContent = jumpCount;
        liveAirTimeText.textContent = totalAirMs;
        lastJumpCmText.textContent = jumpHeightCm.toFixed(1);

        if (jumpHeightCm > bestJumpCm) {
          bestJumpCm = jumpHeightCm;
          bestJumpCmText.textContent = bestJumpCm.toFixed(1);
        }

        addHistoryItem(jumpCount, jumpHeightCm, totalAirMs);

        // Send jump result to Android Kotlin WebView if running inside mobile app
        if (window.AndroidBridge && window.AndroidBridge.onJumpCompleted) {
          window.AndroidBridge.onJumpCompleted(
            parseFloat(jumpHeightCm.toFixed(1)),
            totalAirMs,
            jumpCount
          );
        }
      } else {
        liveAirTimeText.textContent = '0';
      }

      updateStatus('Grounded (Standby)', 'grounded');
    } else if (!isAirborne) {
      liveAirTimeText.textContent = '0';
      updateStatus('Grounded (Standby)', 'grounded');
    }
  } else {
    updateStatus('Detecting feet...', 'warning');
  }

  canvasCtx.restore();
}

let pose = null;
let animationFrameId = null;

async function processVideoFrame() {
  if (videoElement.readyState >= 2 && pose) {
    await pose.send({ image: videoElement });
  }
  animationFrameId = requestAnimationFrame(processVideoFrame);
}

async function startCameraStream() {
  if (activeStream) {
    activeStream.getTracks().forEach((track) => track.stop());
  }
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
  }

  try {
    activeStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: currentFacingMode },
        width: { ideal: 640 },
        height: { ideal: 480 }
      },
      audio: false
    });
    videoElement.srcObject = activeStream;
    await videoElement.play();
    processVideoFrame();
  } catch (err) {
    overlayTitle.textContent = 'Camera Access Error';
    overlayText.innerHTML = `Error: <strong>${err.name}</strong>. Ensure camera permission is granted and the page is served over HTTPS or localhost.`;
  }
}

if (typeof Pose === 'undefined') {
  overlayTitle.textContent = 'AI Library Failed to Load';
  overlayText.textContent = 'An active internet connection is required to load the MediaPipe Pose model.';
} else {
  pose = new Pose({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`
  });

  pose.setOptions({
    modelComplexity: 1,
    smoothLandmarks: true,
    minDetectionConfidence: 0.65,
    minTrackingConfidence: 0.65
  });

  pose.onResults(onResults);
  startCameraStream();
}