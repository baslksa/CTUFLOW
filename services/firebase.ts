import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

function env(name: string) {
  // Vercel Preview/Production will provide these via environment variables
  // Fallback to window.__FIREBASE_CONFIG__ if you ever inject it later (optional)
  return (globalThis as any)?.process?.env?.[name] ?? undefined;
}

const firebaseConfig = {
  apiKey: env("VITE_FIREBASE_API_KEY"),
  authDomain: env("VITE_FIREBASE_AUTH_DOMAIN"),
  projectId: env("VITE_FIREBASE_PROJECT_ID"),
  storageBucket: env("VITE_FIREBASE_STORAGE_BUCKET"),
  messagingSenderId: env("VITE_FIREBASE_MESSAGING_SENDER_ID"),
  appId: env("VITE_FIREBASE_APP_ID"),
};

// Bulletproof initialization
let app;
try {
  if (getApps().length > 0) app = getApp();
  else app = initializeApp(firebaseConfig as any);
} catch (error) {
  console.error("Firebase initialization error:", error);
}

export const db = getFirestore(app);
