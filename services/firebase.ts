import { initializeApp, getApp, getApps } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";


import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";
console.log("ENV PROJECT ID =", import.meta.env.VITE_FIREBASE_PROJECT_ID);

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Safe initialization (prevents duplicate-app)
let app;
try {
  app = getApps().length ? getApp() : initializeApp(firebaseConfig);
} catch (error) {
  console.error("Firebase initialization error:", error);
}


export const db = getFirestore(app);
console.log("RUNTIME FIREBASE PROJECT =", app?.options?.projectId);
console.log("RUNTIME FIRESTORE PROJECT =", db?.app?.options?.projectId);

