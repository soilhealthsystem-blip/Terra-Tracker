#include "addons/TokenHelper.h"
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>
#include <DallasTemperature.h>
#include <Firebase_ESP_Client.h>
#include <OneWire.h>
#include <WiFi.h>
#include <Wire.h>


// ================= WIFI CREDENTIALS =================
const char *WIFI_SSID = "Keerthi";
const char *WIFI_PASSWORD = "12345678";

// ================= RED SOIL FIREBASE CREDENTIALS =================
#define RED_API_KEY "AIzaSyDVso7bXYMQa85dFytOYaZNsYlF3Ns7xHE"
#define RED_DATABASE_URL "http://soil-health-769e1-default-rtdb.firebaseio.com/"

// ================= BLACK SOIL FIREBASE CREDENTIALS =================
#define BLACK_API_KEY "AIzaSyAyznbBCVKEHW4yKBJtaIxWcQs5I0fOt6Q"
#define BLACK_DATABASE_URL                                                     \
  "http://soil-health-black-default-rtdb.firebaseio.com/"

// ================= OLED =================
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define OLED_ADDR 0x3C
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

// ================= SENSOR PINS =================
#define MOISTURE_PIN 34
#define DHT_PIN 4
#define DHT_TYPE DHT22
#define DS18B20_PIN 5
#define S0 18
#define S1 19
#define S2 13
#define S3 14
#define OUT 35

// ================= TCS3200 CALIBRATION VALUES =================
int whiteR = 96, whiteG = 104, whiteB = 99;
int blackR = 358, blackG = 433, blackB = 389;

DHT dht(DHT_PIN, DHT_TYPE);
OneWire oneWire(DS18B20_PIN);
DallasTemperature soilSensor(&oneWire);

// ================= VARIABLES =================
String USER_EMAIL = "harshithaa_gmail_com";

unsigned long lastWiFiCheck = 0;
const unsigned long WIFI_CHECK_INTERVAL = 30000;

bool wifiConnected = false;
bool signupOK = false;
bool firebaseReady = false;

String currentSoil = "RED";
String currentAPIKey = RED_API_KEY;
String currentDatabaseURL = RED_DATABASE_URL;

// ================= STORED NPK VALUES (from button presses) =================
float lastNitrogen = 50.0;
float lastPhosphorus = 35.0;
float lastPotassium = 30.0;
float lastPH = 6.5;

FirebaseData fbdo;
FirebaseAuth auth;
FirebaseConfig config;

// ================= COLOR SENSOR FUNCTIONS =================
int readColorChannel(bool s2State, bool s3State) {
  digitalWrite(S2, s2State);
  digitalWrite(S3, s3State);
  delay(100);

  long total = 0;
  for (int i = 0; i < 10; i++) {
    total += pulseIn(OUT, LOW, 50000);
    delay(20);
  }
  return total / 10;
}

void getRawRGB(int &r, int &g, int &b) {
  r = readColorChannel(LOW, LOW);
  g = readColorChannel(HIGH, HIGH);
  b = readColorChannel(LOW, HIGH);
}

void getCalibratedRGB(int rawR, int rawG, int rawB, int &calR, int &calG,
                      int &calB) {
  calR = constrain(map(rawR, blackR, whiteR, 0, 255), 0, 255);
  calG = constrain(map(rawG, blackG, whiteG, 0, 255), 0, 255);
  calB = constrain(map(rawB, blackB, whiteB, 0, 255), 0, 255);
}

// ================= SWITCH SOIL TYPE =================
void switchSoil(String soil) {
  if (soil == "RED") {
    currentSoil = "RED";
    currentAPIKey = RED_API_KEY;
    currentDatabaseURL = RED_DATABASE_URL;
    Serial.println(F("\n🔴 SWITCHED TO RED SOIL"));
  } else if (soil == "BLACK") {
    currentSoil = "BLACK";
    currentAPIKey = BLACK_API_KEY;
    currentDatabaseURL = BLACK_DATABASE_URL;
    Serial.println(F("\n⚫ SWITCHED TO BLACK SOIL"));
  } else {
    Serial.println(F("❌ Invalid soil type! Use 'r' for Red or 'b' for Black"));
    return;
  }

  if (wifiConnected) {
    config.api_key = currentAPIKey.c_str();
    config.database_url = currentDatabaseURL.c_str();
    config.token_status_callback = tokenStatusCallback;

    signupOK = Firebase.signUp(&config, &auth, "", "");
    Firebase.begin(&config, &auth);
    Firebase.reconnectWiFi(true);
    delay(2000);
    firebaseReady = Firebase.ready();

    if (firebaseReady) {
      Serial.println(F("✅ Firebase connected to new database!"));
    } else {
      Serial.println(F("❌ Firebase connection failed!"));
    }
  }
}

// ================= WIFI CONNECTION =================
bool connectToWiFi() {
  Serial.print(F("Connecting to WiFi"));
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\n✓ WiFi Connected!");
    Serial.print(F("IP: "));
    Serial.println(WiFi.localIP());
    return true;
  }
  Serial.println("\n✗ WiFi Failed!");
  return false;
}

// ================= RECONNECT WIFI =================
void checkAndReconnectWiFi() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println(F("\n⚠️ WiFi lost!"));
    wifiConnected = connectToWiFi();

    if (wifiConnected && !firebaseReady) {
      config.api_key = currentAPIKey.c_str();
      config.database_url = currentDatabaseURL.c_str();
      signupOK = Firebase.signUp(&config, &auth, "", "");
      Firebase.begin(&config, &auth);
      Firebase.reconnectWiFi(true);
      delay(2000);
      firebaseReady = Firebase.ready();
      if (firebaseReady)
        Serial.println(F("✅ Firebase reconnected!"));
    }
  }
}

// ================= UPLOAD FUNCTION (ALL 8 PARAMETERS TOGETHER)
// =================
void uploadToFirebase(int moisture, float airTemp, float soilTemp,
                      float humidity, float nitrogen, float phosphorus,
                      float potassium, float phValue) {
  if (!wifiConnected || !firebaseReady || !signupOK) {
    Serial.println(F("⚠️ Cannot upload - Firebase not ready"));
    return;
  }

  unsigned long currentTime = millis();
  String pushPath = "/users/" + USER_EMAIL + "/sensors/farm1/soilData";

  FirebaseJson json;
  json.set("moisture", moisture);
  json.set("airTemperature", airTemp);
  json.set("soilTemperature", soilTemp);
  json.set("humidity", humidity);
  json.set("nitrogen", nitrogen);
  json.set("phosphorus", phosphorus);
  json.set("potassium", potassium);
  json.set("ph", phValue);
  json.set("soilType", currentSoil);
  json.set("timestamp", currentTime);

  if (Firebase.RTDB.pushJSON(&fbdo, pushPath.c_str(), &json)) {
    Serial.println(F("✅ All data saved to Firebase!"));
  } else {
    Serial.print(F("❌ Firebase Error: "));
    Serial.println(fbdo.errorReason());
  }
}

// ================= READ NITROGEN (Button 1) =================
float readNitrogen() {
  Serial.println(F("\n🧪 Place NITROGEN test tube in front of sensor"));
  Serial.println(F("📌 Press ENTER after placing the test tube..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  Serial.read(); // Clear the enter key

  Serial.println(F("⏳ Waiting 5 seconds for color development..."));
  delay(5000);

  int rawR, rawG, rawB, calR, calG, calB;
  getRawRGB(rawR, rawG, rawB);
  getCalibratedRGB(rawR, rawG, rawB, calR, calG, calB);

  float nitrogen;
  if (calR < calG && calR < calB) {
    if (calR < 60)
      nitrogen = map(calR, 0, 60, 80, 100);
    else if (calR < 100)
      nitrogen = map(calR, 60, 100, 50, 79);
    else if (calR < 160)
      nitrogen = map(calR, 100, 160, 20, 49);
    else
      nitrogen = map(calR, 160, 255, 0, 19);
  } else {
    nitrogen = 50;
  }
  nitrogen = constrain(nitrogen, 0, 100);
  Serial.print(F("✅ Nitrogen: "));
  Serial.print(nitrogen, 1);
  Serial.println(F(" ppm"));

  return nitrogen;
}

// ================= READ PHOSPHORUS (Button 2) =================
float readPhosphorus() {
  Serial.println(F("\n🧪 Place PHOSPHORUS test tube in front of sensor"));
  Serial.println(F("📌 Press ENTER after placing the test tube..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  Serial.read();

  Serial.println(F("⏳ Waiting 5 seconds for color development..."));
  delay(5000);

  int rawR, rawG, rawB, calR, calG, calB;
  getRawRGB(rawR, rawG, rawB);
  getCalibratedRGB(rawR, rawG, rawB, calR, calG, calB);

  float phosphorus;
  if (calB < calR && calB < calG) {
    if (calB < 60)
      phosphorus = map(calB, 0, 60, 80, 100);
    else if (calB < 100)
      phosphorus = map(calB, 60, 100, 50, 79);
    else if (calB < 160)
      phosphorus = map(calB, 100, 160, 20, 49);
    else
      phosphorus = map(calB, 160, 255, 0, 19);
  } else {
    phosphorus = 50;
  }
  phosphorus = constrain(phosphorus, 0, 100);
  Serial.print(F("✅ Phosphorus: "));
  Serial.print(phosphorus, 1);
  Serial.println(F(" ppm"));

  return phosphorus;
}

// ================= READ POTASSIUM (Button 3) =================
float readPotassium() {
  Serial.println(F("\n🧪 Place POTASSIUM test tube in front of sensor"));
  Serial.println(F("📌 Press ENTER after placing the test tube..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  Serial.read();

  Serial.println(F("⏳ Waiting 5 seconds for color development..."));
  delay(5000);

  int rawR, rawG, rawB, calR, calG, calB;
  getRawRGB(rawR, rawG, rawB);
  getCalibratedRGB(rawR, rawG, rawB, calR, calG, calB);

  float potassium;
  int avg = (calR + calG + calB) / 3;
  if (avg > 200)
    potassium = map(avg, 200, 255, 80, 100);
  else if (avg > 150)
    potassium = map(avg, 150, 200, 50, 79);
  else if (avg > 80)
    potassium = map(avg, 80, 150, 20, 49);
  else
    potassium = map(avg, 0, 80, 0, 19);
  potassium = constrain(potassium, 0, 100);
  Serial.print(F("✅ Potassium: "));
  Serial.print(potassium, 1);
  Serial.println(F(" ppm"));

  return potassium;
}

// ================= READ pH (Button 4) =================
float readPH() {
  Serial.println(F("\n🧪 Place pH test tube in front of sensor"));
  Serial.println(F("📌 Press ENTER after placing the test tube..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  Serial.read();

  Serial.println(F("⏳ Waiting 5 seconds for color development..."));
  delay(5000);

  int rawR, rawG, rawB, calR, calG, calB;
  getRawRGB(rawR, rawG, rawB);
  getCalibratedRGB(rawR, rawG, rawB, calR, calG, calB);

  float phValue;
  if (calR < calG && calR < calB && calR < 120) {
    phValue = map(calR, 0, 120, 0, 5);
  } else if (calR > 150 && calG > 150 && calB < 130) {
    phValue = map(calB, 130, 0, 5, 6.5);
  } else if (calG < calR && calG < calB && calG < 130) {
    phValue = map(calG, 130, 0, 6.5, 7.5);
  } else if (calB < calR && calB < calG && calB < 150) {
    phValue = map(calB, 150, 0, 7.5, 14);
  } else {
    phValue = 7.0;
  }
  phValue = constrain(phValue, 0, 14);
  Serial.print(F("✅ pH: "));
  Serial.println(phValue, 1);

  return phValue;
}

// ================= UPDATE OLED DISPLAY =================
void updateOLED(int moisture, float airTemp, float soilTemp, float humidity,
                float nitrogen, float phosphorus, float potassium,
                float phValue) {
  display.clearDisplay();
  display.setCursor(0, 0);
  display.print(currentSoil);
  display.print(" M:");
  display.print(moisture);
  display.println("%");
  display.setCursor(0, 12);
  display.print("T:");
  display.print(airTemp, 1);
  display.print("C S:");
  display.print(soilTemp, 1);
  display.println("C");
  display.setCursor(0, 24);
  display.print("H:");
  display.print(humidity, 1);
  display.println("%");
  display.setCursor(0, 36);
  display.print("N:");
  display.print(nitrogen, 0);
  display.print(" P:");
  display.print(phosphorus, 0);
  display.setCursor(0, 48);
  display.print("K:");
  display.print(potassium, 0);
  display.print(" pH:");
  display.print(phValue, 1);
  display.display();
}

// ================= SETUP =================
void setup() {
  Serial.begin(115200);
  delay(1000);

  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);

  Wire.begin(21, 22);

  Serial.println(F("\n\n================================="));
  Serial.println(F("SOIL HEALTH MONITOR - BUTTON BASED NPK"));
  Serial.println(F("================================="));

  // OLED
  Serial.println(F("Initializing OLED..."));
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println(F("❌ OLED FAILED"));
  } else {
    Serial.println(F("✅ OLED Ready"));
    display.clearDisplay();
    display.setCursor(0, 0);
    display.println(F("Soil Monitor"));
    display.println(F("Ready"));
    display.display();
  }

  // Sensors
  Serial.println(F("Initializing sensors..."));
  dht.begin();
  soilSensor.begin();
  pinMode(S0, OUTPUT);
  pinMode(S1, OUTPUT);
  pinMode(S2, OUTPUT);
  pinMode(S3, OUTPUT);
  pinMode(OUT, INPUT);
  digitalWrite(S0, HIGH);
  digitalWrite(S1, LOW);
  Serial.println(F("✅ Sensors Ready"));

  // WiFi
  Serial.println(F("Connecting to WiFi..."));
  wifiConnected = connectToWiFi();

  // Firebase
  Serial.println(F("Initializing Firebase..."));
  if (wifiConnected) {
    config.api_key = currentAPIKey.c_str();
    config.database_url = currentDatabaseURL.c_str();
    config.token_status_callback = tokenStatusCallback;

    config.timeout.serverResponse = 30000;
    config.timeout.wifiReconnect = 20000;

    Serial.println(F("Firebase signup..."));
    signupOK = Firebase.signUp(&config, &auth, "", "");

    if (signupOK) {
      Serial.println(F("✅ Signup OK"));
    } else {
      Serial.print(F("❌ Signup failed: "));
      Serial.println(config.signer.signupError.message.c_str());
    }

    Firebase.begin(&config, &auth);
    Firebase.reconnectWiFi(true);

    delay(2000);
    firebaseReady = Firebase.ready();

    if (firebaseReady) {
      Serial.println(F("✅ Firebase Ready!"));
    } else {
      Serial.println(F("❌ Firebase Not Ready"));
    }
  }

  // Final display
  if (display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    display.clearDisplay();
    display.setCursor(0, 0);
    display.println(F("System Ready!"));
    display.print(F("WiFi:"));
    display.println(wifiConnected ? F("OK") : F("NO"));
    display.print(F("FB:"));
    display.println(firebaseReady ? F("OK") : F("NO"));
    display.display();
  }

  Serial.println(F("\n=== SYSTEM READY ==="));
  Serial.println(F("Commands: r=RED soil, b=BLACK soil"));
  Serial.println(F("=================================\n"));
}

// ================= LOOP =================
void loop() {

  // Check WiFi periodically
  if (millis() - lastWiFiCheck > WIFI_CHECK_INTERVAL) {
    checkAndReconnectWiFi();
    lastWiFiCheck = millis();
  }

  // Check for soil switch commands
  if (Serial.available()) {
    char cmd = Serial.read();
    if (cmd == 'r' || cmd == 'R') {
      switchSoil("RED");
    } else if (cmd == 'b' || cmd == 'B') {
      switchSoil("BLACK");
    }
  }

  // ========== START NEW CYCLE ==========
  Serial.println(F("\n========================================"));
  Serial.println(F("STARTING NEW READING CYCLE"));
  Serial.println(F("========================================"));

  // STEP 1: Read Moisture
  int moisture =
      constrain(map(analogRead(MOISTURE_PIN), 3000, 1000, 0, 100), 0, 100);
  Serial.print(F("💧 Moisture: "));
  Serial.print(moisture);
  Serial.println(F("%"));

  // STEP 2: Read DHT22 (Air Temp & Humidity)
  float humidity = dht.readHumidity();
  float airTemp = dht.readTemperature();
  if (isnan(humidity)) {
    humidity = 0;
    airTemp = 0;
  }
  Serial.print(F("🌡️ Air Temp: "));
  Serial.print(airTemp, 1);
  Serial.println(F("°C"));
  Serial.print(F("💨 Humidity: "));
  Serial.print(humidity, 1);
  Serial.println(F("%"));

  // STEP 3: Read DS18B20 (Soil Temp)
  soilSensor.requestTemperatures();
  float soilTemp = soilSensor.getTempCByIndex(0);
  if (soilTemp == -127.0)
    soilTemp = 0;
  Serial.print(F("🌍 Soil Temp: "));
  Serial.print(soilTemp, 1);
  Serial.println(F("°C"));

  // STEP 4: Read NITROGEN (Press 1)
  Serial.println(F("\n📌 Press '1' to read NITROGEN..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  char cmd = Serial.read();
  if (cmd == '1') {
    lastNitrogen = readNitrogen();
  } else {
    Serial.println(F("⚠️ Skipping Nitrogen. Using previous value."));
  }

  // STEP 5: Read PHOSPHORUS (Press 2)
  Serial.println(F("\n📌 Press '2' to read PHOSPHORUS..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  cmd = Serial.read();
  if (cmd == '2') {
    lastPhosphorus = readPhosphorus();
  } else {
    Serial.println(F("⚠️ Skipping Phosphorus. Using previous value."));
  }

  // STEP 6: Read POTASSIUM (Press 3)
  Serial.println(F("\n📌 Press '3' to read POTASSIUM..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  cmd = Serial.read();
  if (cmd == '3') {
    lastPotassium = readPotassium();
  } else {
    Serial.println(F("⚠️ Skipping Potassium. Using previous value."));
  }

  // STEP 7: Read pH (Press 4)
  Serial.println(F("\n📌 Press '4' to read pH..."));
  while (Serial.available() == 0) {
    delay(100);
  }
  cmd = Serial.read();
  if (cmd == '4') {
    lastPH = readPH();
  } else {
    Serial.println(F("⚠️ Skipping pH. Using previous value."));
  }

  // STEP 8: Update OLED Display
  updateOLED(moisture, airTemp, soilTemp, humidity, lastNitrogen,
             lastPhosphorus, lastPotassium, lastPH);

  // STEP 9: Upload ALL values to Firebase
  Serial.println(F("\n📤 Uploading all data to Firebase..."));
  uploadToFirebase(moisture, airTemp, soilTemp, humidity, lastNitrogen,
                   lastPhosphorus, lastPotassium, lastPH);

  // STEP 10: Wait 2 minutes before next cycle
  Serial.println(
      F("\n⏳ Cycle complete. Waiting 2 minutes before next cycle..."));
  Serial.println(F("========================================\n"));
  delay(120000); // 2 minutes delay
}