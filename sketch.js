const DEFAULT_MODEL_URL = "https://teachablemachine.withgoogle.com/models/LjV_PAnGa/";
const MODEL_URL_STORAGE_KEY = "tmModelUrl";
const MODEL_URL_PATTERN = /^https:\/\/teachablemachine\.withgoogle\.com\/models\/[A-Za-z0-9_-]+\/$/;
const MODEL_URL_HELP_TEXT = "In Teachable Machine, hit \"Export Model\", choose the \"Upload my model\" tab, then paste the link it gives you here.";
let URL = localStorage.getItem(MODEL_URL_STORAGE_KEY) || DEFAULT_MODEL_URL;

let mlModel;
let capture;
let cameraFrame;
let maxPredictions = 0;
let latestPose = null;
let isPredicting = false;

let availablePoses = [];
let availablePosePool = [];
let gameState = "not started";
let selectedPose = null;
let countdownSeconds = 3;
let lastPoseSnapshot = null;
let finalInference = null;
let finalScore = null;
let countdownStartedAt = null;
let displayedScore = 0;
let scoreAnimationStarted = false;
let streak = 0;

let statuses = [
    "not started",
    "setup",
    "playing",
    "checking",
    "gameover"
];

const BASE_WIDTH = 640*3;
const BASE_HEIGHT = 480*3;
const CANVAS_WIDTH_LIMIT = 0.7;

let startButton = document.querySelector('button.gameover');
let counter = document.querySelector('.countdown');
let poselabel = document.querySelector('.posename');
let score = document.querySelector('.score');
let streakLabel = document.querySelector('.streak');
let modelUrlToggle = document.querySelector('.model-url-toggle');
let modelUrlPanel = document.querySelector('.model-url-panel');
let modelUrlInput = document.querySelector('.model-url-input');
let modelUrlHelp = document.querySelector('.model-url-help');
let modelUrlSave = document.querySelector('.model-url-save');
let mainCanvas;

async function setup() {
    let theCanvas = createCanvas(BASE_WIDTH, BASE_HEIGHT);
    mainCanvas = theCanvas.elt.parentElement;

    pixelDensity(1);

    // "flipped" doesn't work correctly with the model.
    capture = createCapture(VIDEO);
    capture.hide();
    cameraFrame = createGraphics(width, height);

    updateCanvasSize();

    const modelURL = URL + "model.json";
    const metadataURL = URL + "metadata.json";
    mlModel = await tmPose.load(modelURL, metadataURL);
    maxPredictions = mlModel.getTotalClasses();
    availablePoses = (await (await fetch(metadataURL)).json()).labels || [];
    availablePosePool = shuffle(availablePoses.slice(), true);
}

function draw() {
    // Manually flip the image so the model sees it correctly.
    if (capture && gameState !== "checking" && gameState !== "gameover") {
        cameraFrame.clear();
        cameraFrame.push();
        cameraFrame.translate(width, 0);
        cameraFrame.scale(-1, 1);
        cameraFrame.image(capture, 0, 0, width, height);
        cameraFrame.pop();

        image(cameraFrame, 0, 0, width, height);
    }

    switch (gameState) {
        case "not started":
            startButton.classList.add('showing');
            startButton.textContent = "Start";
            counter.classList.remove('showing');
            score.classList.remove('showing');
            streakLabel.classList.remove('showing');
            break;

        case "setup":
            score.classList.remove("showing");
            startButton.classList.remove("showing");

            if (!availablePosePool.length) {
                availablePosePool = shuffle(availablePoses.slice(), true);
            }

            selectedPose = availablePosePool.pop();

            countdownSeconds = 3;
            lastPoseSnapshot = null;
            finalInference = null;
            finalScore = null;
            displayedScore = 0;
            scoreAnimationStarted = false;
            countdownStartedAt = null;

            poselabel.addEventListener("transitionend", () => {
                poselabel.textContent = selectedPose;
                poselabel.classList.add("showing");
            }, { once: true });

            poselabel.classList.remove("showing");
            startTimer(1000);
            break;

        case "playing":
            break;

        case "checking":
            score.classList.add("showing");
            if (finalScore === null && finalInference && selectedPose) {
                const selectedPrediction = finalInference.find((entry) => entry.className === selectedPose);
                finalScore = Math.round((selectedPrediction?.probability ?? 0) * 100);
            }

            if (!scoreAnimationStarted) {
                scoreAnimationStarted = true;
                displayedScore = 0;
                animateScoreToTarget(finalScore ?? 0, (animatedScore) => {
                    displayedScore = animatedScore;
                    score.textContent = `${displayedScore}`;
                }, () => {
                    if(finalScore > 50) {
                        streak++;
                        streakLabel.querySelector('span').textContent = streak;
                        streakLabel.classList.add('showing');
                    }
                    setTimeout(() => {
                        gameState = (finalScore ?? 0) < 50 ? "gameover" : "setup";
                    }, 2000);
                });
            }

            score.textContent = `${displayedScore}`;
            break;

        case "gameover":
            startButton.classList.add('showing');
            startButton.textContent = "Game Over";
            // Show the final result and any end-of-round messaging.
            // Decide whether to restart the flow or wait for another start action.
            break;
    }

    if (gameState === "not started" || gameState === "gameover") {
        modelUrlToggle.classList.add("showing");
    } else {
        modelUrlToggle.classList.remove("showing");
        modelUrlPanel.classList.remove("open");
    }

    if (latestPose) {
        drawPose(latestPose);
    }

    if (gameState === "playing" && mlModel && capture && !isPredicting) {
        isPredicting = true;
        predictFrame();
    }
}

function windowResized() {
    updateCanvasSize();
}

function updateCanvasSize() {
    const targetWidth = Math.floor(Math.min(BASE_WIDTH, windowWidth * CANVAS_WIDTH_LIMIT));
    const targetHeight = Math.floor((targetWidth * BASE_HEIGHT) / BASE_WIDTH);

    resizeCanvas(targetWidth, targetHeight);

    if (capture) {
        capture.size(targetWidth, targetHeight);
    }

    if (cameraFrame) {
        cameraFrame.resizeCanvas(targetWidth, targetHeight);
    }
}

function animateScoreToTarget(targetScore, onUpdate, onComplete) {
    const startTime = performance.now();
    const duration = 1200;

    function step(now) {
        const elapsed = Math.min((now - startTime) / duration, 1);
        const easedProgress = 1 - Math.pow(1 - elapsed, 3);
        const nextScore = Math.round(targetScore * easedProgress);

        onUpdate(nextScore);

        if (elapsed < 1) {
            requestAnimationFrame(step);
        } else {
            onComplete();
        }
    }

    requestAnimationFrame(step);
}

async function predictFrame() {
    try {
        const { pose, posenetOutput } = await mlModel.estimatePose(cameraFrame.elt);
        const prediction = await mlModel.predict(posenetOutput);

        //console.log("prediction state:", gameState);

        for (let i = 0; i < maxPredictions; i++) {
            const classPrediction =
                prediction[i].className + ": " + prediction[i].probability.toFixed(2);
                //console.log(classPrediction);
        }

        if (gameState === "playing") {
            finalInference = prediction;
        }

        // Keep the latest live model output around for the current round state.
        if (gameState === "playing") {
            latestPose = pose;
        }
    } finally {
        isPredicting = false;
    }
}

function drawPose(pose) {
    const minPartConfidence = 0.5;
    const keypointsByPart = new Map(
        pose.keypoints.map((keypoint) => [keypoint.part, keypoint])
    );
    const connections = [
        ["leftShoulder", "rightShoulder"],
        ["leftShoulder", "leftElbow"],
        ["leftElbow", "leftWrist"],
        ["rightShoulder", "rightElbow"],
        ["rightElbow", "rightWrist"],
        ["leftShoulder", "leftHip"],
        ["rightShoulder", "rightHip"],
        ["leftHip", "rightHip"],
        ["leftHip", "leftKnee"],
        ["leftKnee", "leftAnkle"],
        ["rightHip", "rightKnee"],
        ["rightKnee", "rightAnkle"],
    ];

    push();
    stroke('#339eff');
    strokeWeight(4);
    strokeCap(ROUND);

    for (const [startPart, endPart] of connections) {
        const start = keypointsByPart.get(startPart);
        const end = keypointsByPart.get(endPart);

        if (start && end && start.score >= minPartConfidence && end.score >= minPartConfidence) {
            line(start.position.x, start.position.y, end.position.x, end.position.y);
        }
    }

    fill('#b3ff5b');
    noStroke();
    for (const keypoint of pose.keypoints) {
        if (keypoint.score >= minPartConfidence) {
            circle(keypoint.position.x, keypoint.position.y, 11);
        }
    }

    pop();
}


function startTimer(after = 0) {
    setTimeout(() => {
        const countdownDelay = Math.max(700, 1000 - streak * 30);

        counter.textContent = countdownSeconds;
        counter.classList.add("showing");

        for (let i = 1; i <= countdownSeconds; i++) {
            const nextValue = countdownSeconds - i;

            setTimeout(() => {
                const handleTransitionEnd = () => {
                    if (nextValue > 0) {
                        counter.textContent = nextValue;
                        counter.classList.add("showing");
                    }else {
                        mainCanvas.classList.add("snap");
                        gameState = "checking";
                        setTimeout(() => {
                            mainCanvas.classList.remove("snap");
                        }, 3000);
                    }
                };

                counter.addEventListener("transitionend", handleTransitionEnd, { once: true });
                counter.classList.remove("showing");
            }, i * countdownDelay);
        }
    }, after);
    gameState = "playing";
}

startButton.addEventListener('click', () => {
    if(gameState === "gameover") {
        streak = 0;
        streakLabel.querySelector('span').textContent = streak;
        streakLabel.classList.remove('showing');
    }
    gameState = "setup";
});

modelUrlToggle.addEventListener('click', (event) => {
    const opening = !modelUrlPanel.classList.contains('open');
    modelUrlPanel.classList.toggle('open');

    if (opening) {
        modelUrlInput.value = URL;
        updateModelUrlState();
        modelUrlInput.focus();
        event.stopPropagation();
    }
});

document.addEventListener('click', (event) => {
    if (!modelUrlPanel.classList.contains('open')) {
        return;
    }

    if (!modelUrlPanel.contains(event.target) && event.target !== modelUrlToggle) {
        modelUrlPanel.classList.remove('open');
    }
});

function updateModelUrlState() {
    const value = modelUrlInput.value.trim();

    modelUrlHelp.classList.remove('error', 'success');

    if (!value) {
        modelUrlSave.disabled = true;
        modelUrlHelp.textContent = MODEL_URL_HELP_TEXT;
        return;
    }

    if (!MODEL_URL_PATTERN.test(value)) {
        modelUrlSave.disabled = true;
        modelUrlHelp.textContent = "That doesn't look like a Teachable Machine Model URL, maybe try to copy it again?";
        modelUrlHelp.classList.add('error');
        return;
    }

    if (value === URL) {
        modelUrlSave.disabled = true;
        modelUrlHelp.textContent = "The model is loaded and working!.";
        return;
    }

    modelUrlSave.disabled = false;
    modelUrlHelp.textContent = "Click \"Save & Reload\" to use the new model you pasted in.";
    modelUrlHelp.classList.add('success');
}

function saveModelUrl() {
    const newUrl = modelUrlInput.value.trim();

    if (modelUrlSave.disabled || !MODEL_URL_PATTERN.test(newUrl)) {
        return;
    }

    localStorage.setItem(MODEL_URL_STORAGE_KEY, newUrl);
    location.reload();
}

modelUrlInput.addEventListener('input', updateModelUrlState);

modelUrlSave.addEventListener('click', saveModelUrl);

modelUrlInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
        saveModelUrl();
    }
});

updateModelUrlState();
