import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  onSnapshot,
  setDoc,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export function createFirebaseServices(config) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const database = getFirestore(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  function habitsCollection(uid) {
    return collection(database, "users", uid, "habits");
  }

  return {
    observeAuth(onChange, onError) {
      return onAuthStateChanged(auth, onChange, onError);
    },
    signIn() {
      return signInWithPopup(auth, provider);
    },
    signOut() {
      return signOut(auth);
    },
    async loadHabits(uid) {
      const snapshot = await getDocs(habitsCollection(uid));
      return snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
    },
    watchHabits(uid, onChange, onError) {
      return onSnapshot(
        habitsCollection(uid),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (snapshot.metadata.hasPendingWrites) return;
          onChange(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
        },
        onError,
      );
    },
    saveHabit(uid, habit) {
      const { id, ...data } = habit;
      return setDoc(doc(database, "users", uid, "habits", id), data);
    },
    deleteHabit(uid, id) {
      return deleteDoc(doc(database, "users", uid, "habits", id));
    },
  };
}
