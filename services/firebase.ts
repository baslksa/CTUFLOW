import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAs_example_key", 
  authDomain: "ctuflow-6774f.firebaseapp.com",
  projectId: "ctuflow-6774f",
  storageBucket: "ctuflow-6774f.firebasestorage.app",
  messagingSenderId: "36737525287",
  appId: "1:36737525287:web:866299f1b0728c8945f8f8"
};

// Bulletproof initialization
let app;
try {
  if (getApps().length > 0) {
    app = getApp();
  } else {
    app = initializeApp(firebaseConfig);
  }
} catch (error) {
  console.error("Firebase initialization error:", error);
}

export const db = getFirestore(app);
