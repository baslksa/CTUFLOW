import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAs_example_key", // This should be your actual key
  authDomain: "ctuflow-6774f.firebaseapp.com",
  projectId: "ctuflow-6774f",
  storageBucket: "ctuflow-6774f.firebasestorage.app",
  messagingSenderId: "36737525287",
  appId: "1:36737525287:web:866299f1b0728c8945f8f8"
};

// This check prevents the "App already exists" crash
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const db = getFirestore(app);
