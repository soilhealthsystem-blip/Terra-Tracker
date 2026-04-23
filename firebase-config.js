// ================= FIREBASE CONFIG =================
const redConfig = {
    apiKey: "AIzaSyDVso7bXYMQa85dFytOYaZNsYlF3Ns7xHE",
    authDomain: "soil-health-769e1.firebaseapp.com",
    databaseURL: "https://soil-health-769e1-default-rtdb.firebaseio.com",
    projectId: "soil-health-769e1",
    storageBucket: "soil-health-769e1.appspot.com",
    messagingSenderId: "960893514414",
    appId: "1:960893514414:web:0a68eb48d7fe2fc0d3f33f"
};

const blackConfig = {
    apiKey: "AIzaSyAyznbBCVKEHW4yKBJtaIxWcQs5I0fOt6Q",
    authDomain: "soil-health-black.firebaseapp.com",
    databaseURL: "https://soil-health-black-default-rtdb.firebaseio.com",
    projectId: "soil-health-black",
    storageBucket: "soil-health-black.firebasestorage.app",
    messagingSenderId: "156851427788",
    appId: "1:156851427788:web:cfb3ff2ae2d3827e046569",
    measurementId: "G-ZFK8R2K95X"
};

// Initialize Both Apps
let appRed, appBlack;

if (!firebase.apps.length) {
    appRed = firebase.initializeApp(redConfig, "RED");
    appBlack = firebase.initializeApp(blackConfig, "BLACK");
} else {
    appRed = firebase.app("RED");
    appBlack = firebase.app("BLACK");
}

const auth = appRed.auth(); // Unified Auth on Red Soil Project
window.auth = auth;

const dbRed = appRed.database();
const dbBlack = appBlack.database();
window.dbRed = dbRed;
window.dbBlack = dbBlack;

// Helper to convert email to valid Firebase DB key
function encodeEmail(email) {
    if (!email) return null;
    return email.replace(/[\.\#\$\[\]@]/g, '_');
}
window.encodeEmail = encodeEmail;

let currentUserId = null;
let activeSensorRef = null;

// Retrieve the currently active database based on soil selection
function getActiveDatabase() {
    const soilSelect = document.getElementById("soil-selector");
    if (!soilSelect) return dbRed; // Default if not available
    const val = soilSelect.value;
    if (val === "black") return dbBlack;
    return dbRed; // "general" or "red" will default to Red
}
window.getActiveDatabase = getActiveDatabase;

// ================= AUTH CHECK =================
auth.onAuthStateChanged(user => {
    const url = window.location.href;
    const isLoginPage = url.includes("login.html");
    const isSignupPage = url.includes("signup.html");
    const isIndexPage = url.includes("index.html") || window.location.pathname === "/" || window.location.pathname.endsWith("/");

    if (user) {
        currentUserId = encodeEmail(user.email);
        console.log("✅ Logged in as:", currentUserId);

        if (!isLoginPage && !isSignupPage && !isIndexPage) {

            // Wait for DOM
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", initializeDashboard);
            } else {
                initializeDashboard();
            }
        }
    } else {
        if (!isLoginPage && !isSignupPage && !isIndexPage) {
            window.location.href = "login.html";
        }
    }
});

function initializeDashboard() {
    if (!localStorage.getItem("farmLocation")) {
        localStorage.setItem("farmLocation", "farm1");
    }
    loadUserProfile();
    startFirebaseListener();

    // Attach listener for soil changes
    const soilSelect = document.getElementById("soil-selector");
    if (soilSelect) {
        // Load preference
        const savedSoil = localStorage.getItem("selectedSoil") || "general";
        soilSelect.value = savedSoil;

        // Soil listener moved directly into dashboard.html for instant override

        ensureUserProfileInActiveDB().then(() => {
            startFirebaseListener();
        });
    }
}

// Check/Copy user profile into ACTIVE database (so user exists in both DBs eventually)
async function ensureUserProfileInActiveDB() {
    if (!currentUserId) return;
    const db = getActiveDatabase();

    const snapshot = await db.ref("users/" + currentUserId + "/profile").once("value");
    if (!snapshot.exists()) {
        console.log("Profile not found in current DB. Fetching from dbRed to sync...");
        // Fetch from red (primary)
        const primarySnap = await dbRed.ref("users/" + currentUserId + "/profile").once("value");
        if (primarySnap.exists()) {
            await db.ref("users/" + currentUserId + "/profile").set(primarySnap.val());
            console.log("Profile cloned to active database.");
        }
    }
}

// ================= LOAD USER PROFILE =================
function loadUserProfile() {
    const db = getActiveDatabase();
    db.ref("users/" + currentUserId + "/profile")
        .once("value")
        .then(snapshot => {
            const data = snapshot.val();
            if (!data) return;

            const el = document.getElementById("user-name");
            if (el) el.textContent = data.name;
        });
}
// ================= OPTIMAL RANGES =================
const OPTIMAL_RANGES = {
    soilTemperature: { min: 20, max: 35 },
    airTemperature: { min: 18, max: 38 },
    moisture: { min: 30, max: 65 },
    humidity: { min: 40, max: 75 },
    pH: { min: 6.0, max: 7.5 },
    nitrogen: { min: 30, max: 80 },
    phosphorus: { min: 20, max: 60 },
    potassium: { min: 50, max: 100 }
};

// ================= STATUS =================
function getStatus(fieldName, value) {
    const range = OPTIMAL_RANGES[fieldName];
    if (!range) return { text: "—", cssClass: "status-optimal", i18n: "stat_optimal" };

    const span = range.max - range.min;

    if (value < range.min) {
        if (value < range.min - (span * 0.3)) return { text: "Very Low", cssClass: "status-low", i18n: "stat_verylow" };
        return { text: "Low", cssClass: "status-low", i18n: "stat_low" };
    }
    if (value > range.max) {
        return { text: "High", cssClass: "status-low", i18n: "stat_high" };
    }

    if (fieldName === 'nitrogen' || fieldName === 'phosphorus' || fieldName === 'potassium') {
        return { text: "Medium", cssClass: "status-optimal", i18n: "stat_medium" };
    }

    return { text: "Optimal", cssClass: "status-optimal", i18n: "stat_optimal" };
}

// ================= UPDATE CARD =================
function updateCard(valueId, statusId, fieldName, value, unit) {
    const valEl = document.getElementById(valueId);
    const statusEl = document.getElementById(statusId);

    if (valEl) {
        if (value === undefined || value === null) {
            valEl.textContent = "--" + unit;
        } else {
            valEl.textContent = value + unit;
        }
    }

    if (statusEl) {
        if (fieldName === 'soilType') {
            statusEl.textContent = "—";
            statusEl.className = "metric-status status-optimal";
        } else {
            const status = getStatus(fieldName, value);

            // Hook up i18n translation based on the selected language
            const langSelect = document.getElementById("language-switcher");
            const lang = langSelect ? langSelect.value : "en";

            let transText = status.text;
            if (typeof translations !== 'undefined' && translations[lang] && status.i18n) {
                transText = translations[lang][status.i18n] || status.text;
            }

            if (status.i18n) {
                statusEl.setAttribute("data-i18n", status.i18n);
            }

            statusEl.textContent = transText;
            statusEl.className = "metric-status " + status.cssClass;
        }
    }
}

// ================= MAIN LISTENER =================
function startFirebaseListener() {
    const locationId = localStorage.getItem("farmLocation") || "farm1";
    const db = getActiveDatabase();
    console.log("USER:", currentUserId);
    console.log("LOCATION:", locationId);
    console.log("PATH:", `users/${currentUserId}/sensors/${locationId}/soilData`);
    // Cleanup active listener from previous database/soil
    if (activeSensorRef) {
        activeSensorRef.off("value");
    }
    activeSensorRef = db
        .ref(`users/${currentUserId}/sensors/${locationId}/soilData`)
        .orderByChild("timestamp").limitToLast(1)
    //activeSensorRef = db.ref(`users/${currentUserId}/sensors/${locationId}/soilData`);

    // Clear UI before loading new sensor data
    clearDashboardUI();

    activeSensorRef.on("value", snapshot => {
        const data = snapshot.val();
        if (!data) {
            console.warn(`⚠️ The Web App connected successfully, but FOUND NO DATA at: users/${currentUserId}/sensors/${locationId}/soilData`);
            console.warn(`Please check your Firebase console to see if the ESP32 pushed data here!`);
            return;
        }

        // We use forEach because Firebase guarantees ordering in a snapshot, whereas Object.values is random!
        let latest = null;
        snapshot.forEach(child => {
            latest = child.val();
        });

        if (!latest) return;

        console.log(`📡 Latest Data received from ${db.app.name}:`, latest);

        updateCard("val-soil-temp", "status-soil-temp", "soilTemperature", latest.soilTemperature !== undefined ? latest.soilTemperature : 0, "°C");
        updateCard("val-air-temp", "status-air-temp", "airTemperature", latest.airTemperature !== undefined ? latest.airTemperature : 0, "°C");
        updateCard("val-moisture", "status-moisture", "moisture", latest.moisture !== undefined ? latest.moisture : 0, "%");
        updateCard("val-humidity", "status-humidity", "humidity", latest.humidity !== undefined ? latest.humidity : 0, "%");
        updateCard("val-ph", "status-ph", "pH", latest.pH !== undefined ? latest.pH : 0, "");

        updateCard("val-nitrogen", "status-nitrogen", "nitrogen", latest.nitrogen !== undefined ? latest.nitrogen : '--', "");
        updateCard("val-phosphorus", "status-phosphorus", "phosphorus", latest.phosphorus !== undefined ? latest.phosphorus : '--', "");
        updateCard("val-potassium", "status-potassium", "potassium", latest.potassium !== undefined ? latest.potassium : '--', "");
        updateCard("val-soiltype", "status-soiltype", "soilType", latest.soilType || '--', "");

        checkAlerts(latest);
        updateRecommendation(latest);
        checkAndSendSMSAlert(latest);
    }, (error) => {
        console.error("FIREBASE PERMISSION ERROR:", error);
        alert("Firebase Permission Denied! Please check your Realtime Database Rules.");
    });
}

function clearDashboardUI() {
    const reset = id => { const el = document.getElementById(id); if (el) el.textContent = "--"; };
    reset("val-soil-temp"); reset("val-air-temp"); reset("val-moisture");
    reset("val-humidity"); reset("val-ph");
    reset("val-nitrogen"); reset("val-phosphorus"); reset("val-potassium"); reset("val-soiltype");

    // reset chart array
    historyData = { labels: [], soilTemp: [], moisture: [], pH: [] };
    if (sensorChart) {
        sensorChart.data.labels = [];
        sensorChart.data.datasets.forEach(ds => ds.data = []);
        sensorChart.update();
    }
}

// ================= SAVE SENSOR DATA =================
function saveSensorData(data) {
    if (!currentUserId) return;

    const locationId = localStorage.getItem("farmLocation") || "farm1";
    const db = getActiveDatabase();

    db.ref(`users/${currentUserId}/sensors/${locationId}/soilData`)
        .push({
            //...data
            timestamp: Date.now(),
            soilTemperature: Number(data.soilTemperature),
            airTemperature: Number(data.airTemperature),
            moisture: Number(data.moisture),
            humidity: Number(data.humidity),
            pH: Number(data.pH)
        });
}

// ================= ALERT SYSTEM =================
let lastAlertTime = 0;
const ALERT_COOLDOWN = 300000;

function checkAlerts(data) {
    if (Date.now() - lastAlertTime < ALERT_COOLDOWN) return;

    let msg = null;

    if (data.moisture < 15) msg = `⚠️ Soil too dry (${data.moisture}%)`;
    else if (data.pH < 5) msg = `⚠️ pH too low (${data.pH})`;
    else if (data.soilTemperature > 40) msg = `⚠️ Soil overheating (${data.soilTemperature}°C)`;

    if (msg) {
        alert(msg);
        lastAlertTime = Date.now();
    }
}

// ================= CHART =================
let sensorChart = null;

let historyData = {
    labels: [],
    soilTemp: [],
    moisture: [],
    pH: []
};

function updateRecommendation(data) {
    const el = document.getElementById("rec-text");
    if (!el) return;

    let recKeys = [];

    // Nitrogen
    if (data.nitrogen !== undefined && data.nitrogen < OPTIMAL_RANGES.nitrogen.min) {
        recKeys.push("rec_nitrogen_low");
    } else if (data.nitrogen !== undefined && data.nitrogen > OPTIMAL_RANGES.nitrogen.max) {
        recKeys.push("rec_nitrogen_high");
    } else {
        recKeys.push("rec_nitrogen_opt");
    }

    // Phosphorus
    if (data.phosphorus !== undefined && data.phosphorus < OPTIMAL_RANGES.phosphorus.min) {
        recKeys.push("rec_phosphorus_low");
    } else if (data.phosphorus !== undefined && data.phosphorus > OPTIMAL_RANGES.phosphorus.max) {
        recKeys.push("rec_phosphorus_high");
    } else {
        recKeys.push("rec_phosphorus_opt");
    }

    // Potassium
    if (data.potassium !== undefined && data.potassium < OPTIMAL_RANGES.potassium.min) {
        recKeys.push("rec_potassium_low");
    } else if (data.potassium !== undefined && data.potassium > OPTIMAL_RANGES.potassium.max) {
        recKeys.push("rec_potassium_high");
    } else {
        recKeys.push("rec_potassium_opt");
    }

    // pH
    if (data.pH !== undefined && data.pH < OPTIMAL_RANGES.pH.min) {
        recKeys.push("rec_ph_low");
    } else if (data.pH !== undefined && data.pH > OPTIMAL_RANGES.pH.max) {
        recKeys.push("rec_ph_high");
    } else {
        recKeys.push("rec_ph_opt");
    }

    const langSelect = document.getElementById("language-switcher");
    const lang = langSelect ? langSelect.value : "en";

    // Helper to get text safely
    const getText = (key) => {
        if (typeof translations !== 'undefined' && translations[lang] && translations[lang][key]) {
            return translations[lang][key];
        }
        return key;
    };

    el.innerHTML = "<ul style='padding-left: 1rem; color: var(--text-secondary);'>" +
        recKeys.map(k => `<li style='margin-bottom:0.8rem;' data-i18n="${k}">${getText(k)}</li>`).join("") +
        "</ul>";
}

// ================= FAST2SMS ALERT SYSTEM =================
const FAST2SMS_API_KEY = "YOUR_API_KEY_HERE"; // Replace with your key from fast2sms.com/dashboard/dev-api
const SMS_COOLDOWN = 3600000; // 1 hour in milliseconds
let cachedUserPhone = null; // Loaded from Firebase profile

// Load user phone number from Firebase profile
function loadUserPhone() {
    if (cachedUserPhone) return Promise.resolve(cachedUserPhone);
    if (!currentUserId) return Promise.resolve(null);

    const db = getActiveDatabase();
    return db.ref("users/" + currentUserId + "/profile/phone")
        .once("value")
        .then(snapshot => {
            const phone = snapshot.val();
            if (phone) {
                // Clean phone number: keep only digits
                cachedUserPhone = phone.replace(/\D/g, '');
                // Fast2SMS expects 10-digit Indian numbers without +91
                if (cachedUserPhone.startsWith('91') && cachedUserPhone.length === 12) {
                    cachedUserPhone = cachedUserPhone.substring(2);
                }
                console.log("📱 User phone loaded for Fast2SMS:", cachedUserPhone);
            }
            return cachedUserPhone;
        });
}

// Build the short SMS message from current sensor breaches (Keep under 160 chars for 1 SMS cost)
function buildSMSMessage(data, breaches) {
    let parts = [];
    
    breaches.forEach(b => {
        let param = b.param === "nitrogen" ? "N" : b.param === "phosphorus" ? "P" : b.param === "potassium" ? "K" : "pH";
        parts.push(`${param}-${b.status.toUpperCase()}(${b.value})`);
    });

    let msg = `TerraTracker Alert! ${parts.join(" ")}. Check dashboard for full fertilizer recommendations.`;
    return msg;
}

// Automated fetch call to Fast2SMS Quick Route API
async function sendFast2SMS(phoneNumber, message) {
    if (FAST2SMS_API_KEY === "YOUR_API_KEY_HERE") {
        console.warn("⚠️ Cannot send Fast2SMS. API Key is missing! Add it at the top of firebase-config.js.");
        return;
    }

    const payload = {
        route: "q",
        message: message,
        numbers: phoneNumber,
        flash: 0
    };

    try {
        console.log("📤 Sending Fast2SMS to:", phoneNumber);
        const response = await fetch("https://www.fast2sms.com/dev/bulkV2", {
            method: "POST",
            headers: {
                "authorization": FAST2SMS_API_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        console.log("✅ Fast2SMS Response:", data);
        if(data.return === true) {
            // Update UI status if needed
            const statusEl = document.getElementById("sms-status");
            if (statusEl) {
                const now = new Date();
                statusEl.innerHTML = `<i class="fa-solid fa-message"></i> SMS Sent: ${now.toLocaleTimeString()}`;
                statusEl.style.color = "var(--primary-green)";
            }
        } else {
            console.error("❌ Fast2SMS failed:", data.message);
        }
    } catch (error) {
        console.error("❌ Fetch error while sending Fast2SMS:", error);
    }
}

// Main function: check thresholds, apply cooldown + change detection, then send SMS
function checkAndSendSMSAlert(data) {
    // Step 1: Identify all breaches (only N, P, K, pH)
    let breaches = [];

    if (data.nitrogen !== undefined && data.nitrogen < OPTIMAL_RANGES.nitrogen.min) {
        breaches.push({ param: "nitrogen", status: "low", value: data.nitrogen });
    } else if (data.nitrogen !== undefined && data.nitrogen > OPTIMAL_RANGES.nitrogen.max) {
        breaches.push({ param: "nitrogen", status: "high", value: data.nitrogen });
    }

    if (data.phosphorus !== undefined && data.phosphorus < OPTIMAL_RANGES.phosphorus.min) {
        breaches.push({ param: "phosphorus", status: "low", value: data.phosphorus });
    } else if (data.phosphorus !== undefined && data.phosphorus > OPTIMAL_RANGES.phosphorus.max) {
        breaches.push({ param: "phosphorus", status: "high", value: data.phosphorus });
    }

    if (data.potassium !== undefined && data.potassium < OPTIMAL_RANGES.potassium.min) {
        breaches.push({ param: "potassium", status: "low", value: data.potassium });
    } else if (data.potassium !== undefined && data.potassium > OPTIMAL_RANGES.potassium.max) {
        breaches.push({ param: "potassium", status: "high", value: data.potassium });
    }

    if (data.pH !== undefined && data.pH < OPTIMAL_RANGES.pH.min) {
        breaches.push({ param: "pH", status: "low", value: data.pH });
    } else if (data.pH !== undefined && data.pH > OPTIMAL_RANGES.pH.max) {
        breaches.push({ param: "pH", status: "high", value: data.pH });
    }

    // Step 2: No breaches? Do nothing.
    if (breaches.length === 0) {
        console.log("✅ All values optimal — no SMS alert needed.");
        return;
    }

    // Step 3: Change detection — compare with last alerted state
    const currentBreachState = JSON.stringify(breaches.map(b => b.param + ":" + b.status).sort());
    const lastBreachState = localStorage.getItem("sms_last_breach_state");

    if (currentBreachState === lastBreachState) {
        console.log("📱 Same breach state as last alert — skipping SMS.");
        return;
    }

    // Step 4: Cooldown check — ensure 1 hour has passed since last alert
    const lastSentTime = parseInt(localStorage.getItem("sms_last_sent_time") || "0");
    const now = Date.now();

    if (now - lastSentTime < SMS_COOLDOWN) {
        const minutesLeft = Math.ceil((SMS_COOLDOWN - (now - lastSentTime)) / 60000);
        console.log(`📱 Cooldown active — ${minutesLeft} minutes until next alert allowed.`);
        return;
    }

    // Step 5: Build message and send via Fast2SMS
    loadUserPhone().then(phone => {
        if (!phone) {
            console.warn("📱 No phone number found in user profile — cannot send SMS alert.");
            return;
        }

        const message = buildSMSMessage(data, breaches);
        sendFast2SMS(phone, message);

        // Step 6: Save state to localStorage
        localStorage.setItem("sms_last_sent_time", now.toString());
        localStorage.setItem("sms_last_breach_state", currentBreachState);

        console.log("📱 SMS alert sent! Cooldown started (1 hour).");
    });
}
