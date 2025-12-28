import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyApd0eExYCOZbrqs0jMM9YguTTJPUC5HfA",
  authDomain: "ctuflow-6774f.firebaseapp.com",
  projectId: "ctuflow-6774f",
  storageBucket: "ctuflow-6774f.firebasestorage.app",
  messagingSenderId: "378886808884",
  appId: "1:378886808884:web:14e1b9e2c9a131b3037161"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
