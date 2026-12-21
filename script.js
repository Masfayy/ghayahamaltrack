  // Import the functions you need from the SDKs you need
import {getAuth,GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
  import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
  import { getAnalytics } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-analytics.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";
import {getFirestore,collection,doc,getDoc,getDocs,addDoc,setDoc,updateDoc,query,where,orderBy,serverTimestamp,limit} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
  // TODO: Add SDKs for Firebase products that you want to use
  //  https://firebase.google.com/docs/web/setup#available-libraries
  // Your web app's Firebase configuration
  // For Firebase JS SDK v7.20.0 and later, measurementId is optional
  const firebaseConfig = {
    apiKey: "AIzaSyAto0e7VUE0B8R07K_Dpic-iDFCuhPHmKU",
    authDomain: "kegiatanipmselamaramadhan.firebaseapp.com",
    projectId: "kegiatanipmselamaramadhan",
    storageBucket: "kegiatanipmselamaramadhan.firebasestorage.app",
    messagingSenderId: "622646995925",
    appId: "1:622646995925:web:7fd432bdbd5556afe8eb5c",
    measurementId: "G-3PVHD77JWP"
  };

const CONFIG = {
  adminEmails: [
  "masehmas107@gmail.com",
  "fayyabdul.107@gmail.com",
  "ipmakt.2627@gmail.com"
  ],
  org: "PR IPM SMK Muhammadiyah 1 Jakarta",
  school: "SMK Muhammadiyah 1 Jakarta",
  pc: "PC IPM Kemayoran 1",
  title: "GHAYAH AMALTRACK",
  maxUploadBytes: 5 * 1024 * 1024
};
 
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

let currentUser = null;
let currentProfile = null;
let cachedTasks = [];
let cachedReports = [];

const $ = (id) => document.getElementById(id);
const isAdminEmail = (email) => CONFIG.adminEmails.map(x => x.toLowerCase()).includes((email || "").toLowerCase());
const isAdmin = () => !!currentUser && isAdminEmail(currentUser.email);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[ch]));
const showToast = (message, error = false) => {
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", error);
  el.classList.remove("hidden");
  window.setTimeout(() => el.classList.add("hidden"), 3500);
};
const dateLabel = (value) => {
  if (!value) return "Tanggal tidak tersedia";
  const date = value.toDate ? value.toDate() : new Date(value);
  return date.toLocaleDateString("id-ID", { day:"numeric", month:"short", year:"numeric" });
};
const statusLabel = (status) => ({
  pending: ["Menunggu admin", "warning"],
  revision: ["Perlu revisi", "error"],
  approved: ["Dikonfirmasi", "success"],
  rejected: ["Ditolak", "error"]
}[status] || ["Belum dilaporkan", ""]);

function applyIdentity() {
  const local = JSON.parse(localStorage.getItem("rit_identity") || "{}");
  const org = local.org || CONFIG.org;
  const school = local.school || CONFIG.school;
  const title = local.title || CONFIG.title;
  $("orgShort").textContent = title;
  $("schoolShort").textContent = org;
  $("heroTitle").textContent = local.heroTitle || "Ramadan yang bermakna, kader yang berdampak.";
  $("footerOrg").textContent = `${org} • ${school}`;
  $("settingOrg").value = org;
  $("settingSchool").value = school;
  $("settingPc").value = local.pc || CONFIG.pc;
  $("settingTitle").value = title;
}

function showView(viewId) {
  ["publicView","workspaceView","adminView"].forEach(id => $(id).classList.toggle("hidden", id !== viewId));
  document.querySelectorAll("[data-view]").forEach(btn => btn.classList.toggle("active", btn.dataset.view === viewId));
  window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll("[data-view]").forEach(btn => btn.addEventListener("click", () => showView(btn.dataset.view)));
$("brandHome").addEventListener("click", e => { e.preventDefault(); showView("publicView"); });
$("heroLogin").addEventListener("click", loginGoogle);
$("loginBtn").addEventListener("click", loginGoogle);
$("logoutBtn").addEventListener("click", async () => {
  try { await signOut(auth); showView("publicView"); showToast("Kamu sudah keluar."); }
  catch (e) { showToast(e.message, true); }
});
let loginSedangDiproses = false;

async function loginGoogle() {
  if (loginSedangDiproses) return;
  loginSedangDiproses = true;
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    console.error("Login Google gagal:", error);
  } finally {
    loginSedangDiproses = false;
  }
}
async function ensureProfile(user) {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  const admin = isAdminEmail(user.email);
  if (!snap.exists()) {
    const profile = {
      uid: user.uid, email: user.email || "", displayName: user.displayName || "Kader IPM",
      photoURL: user.photoURL || "", role: admin ? "admin" : "pending",
      points: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    };
    await setDoc(userRef, profile);
    return { ...profile, role: admin ? "admin" : "pending" };
  }
  const data = snap.data();
  // Admin email is authoritative in frontend; rules also enforce the same allowlist.
  if (admin && data.role !== "admin") await updateDoc(userRef, { role: "admin", updatedAt: serverTimestamp() });
  return { ...data, role: admin ? "admin" : data.role };
}

async function handleUser(user) {
  currentUser = user;
  currentProfile = null;
  $("loginBtn").classList.toggle("hidden", !!user);
  $("logoutBtn").classList.toggle("hidden", !user);
  $("workspaceNav").classList.add("hidden");
  $("adminNav").classList.add("hidden");
  if (!user) { showView("publicView"); await loadPublic(); return; }

  try {
    currentProfile = await ensureProfile(user);
    if (currentProfile.role === "pending") {
      showView("publicView");
      showToast("Pendaftaran tercatat. Tunggu admin menyetujui akses kader.");
    } else if (currentProfile.role === "rejected") {
      showView("publicView");
      showToast("Akses akun ini belum disetujui. Hubungi admin.", true);
    } else {
      $("workspaceNav").classList.remove("hidden");
      $("cadreName").textContent = currentProfile.displayName || user.displayName || "Kader";
      $("displayName").value = currentProfile.displayName || user.displayName || "";
      if (isAdmin()) $("adminNav").classList.remove("hidden");
      showView("workspaceView");
      await loadWorkspace();
      if (isAdmin()) await loadAdmin();
    }
    await loadPublic();
  } catch (e) {
    console.error(e);
    showToast(`Gagal membaca profil/data. Periksa Firestore Rules. (${e.code || e.message})`, true);
  }
}
onAuthStateChanged(auth, handleUser);

async function loadHijriDate() {
  const now = new Date();
  $("gregorianDate").textContent = now.toLocaleDateString("id-ID", { weekday:"long", day:"numeric", month:"long", year:"numeric" });
  try {
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const yyyy = now.getFullYear();
    const response = await fetch(`https://api.aladhan.com/v1/gToH/${dd}-${mm}-${yyyy}?calendarMethod=HJCoSA`);
    if (!response.ok) throw new Error("API kalender tidak tersedia");
    const json = await response.json();
    const hijri = json.data.hijri;
    $("hijriDate").textContent = `${hijri.day} ${hijri.month.en} ${hijri.year} H`;
    $("calendarNote").textContent = "Konversi dari AlAdhan (metode HJCoSA); tanggal resmi Muhammadiyah dapat berbeda.";
  } catch (e) {
    $("hijriDate").textContent = "Kalender Hijriah belum tersedia";
    $("calendarNote").textContent = "Periksa koneksi internet. Tanggal Masehi tetap tampil.";
  }
}

async function loadPublic() {
  await loadHijriDate();
  try {
    const [taskSnap, reportSnap] = await Promise.all([
      getDocs(query(collection(db, "tasks"), where("isPublic", "==", true), where("assignedToEmail", "==", ""), limit(60))),
      getDocs(query(collection(db, "reports"), where("status", "==", "approved"), limit(80)))
    ]);
    const tasks = taskSnap.docs.map(d =>  ({ id:d.id, ...d.data() }));
    const reports = reportSnap.docs.map(d => ({ id:d.id, ...d.data() }));
    $("taskCount").textContent = tasks.length;
    $("doneCount").textContent = reports.length;
    $("cadreCount").textContent = new Set(reports.map(r => r.uid)).size;
    $("publicTasks").innerHTML = tasks.length ? tasks.map(task => `
      <article class="task-card"><div><h3>${escapeHtml(task.title)}</h3><p>${escapeHtml(task.description)}</p>
      <div class="task-meta"><span class="tag">${Number(task.points || 0)} poin maks.</span><span class="tag">${task.assignedToEmail ? "Tugas khusus" : "Terbuka untuk kader"}</span></div></div>
      <button class="btn btn-outline" data-public-login>Ikut tugas</button></article>`).join("") : '<div class="empty">Belum ada tugas yang dipublikasikan admin.</div>';
    document.querySelectorAll("[data-public-login]").forEach(b => b.addEventListener("click", loginGoogle));
    $("publicCompletions").innerHTML = reports.length ? reports.map(r => `
      <article class="completion-card"><div><h3>${escapeHtml(r.taskTitle || "Tugas Ramadan")}</h3><p>${escapeHtml(r.displayName || "Kader IPM")} • dikonfirmasi ${dateLabel(r.reviewedAt)}</p></div><span class="tag success">+${Number(r.awardedPoints || 0)} poin</span></article>`).join("") : '<div class="empty">Belum ada laporan yang dikonfirmasi.</div>';
  } catch (e) {
    console.error(e);
    $("publicTasks").innerHTML = '<div class="empty">Data belum dapat dimuat. Pastikan Firestore sudah dibuat dan Rules telah dipasang.</div>';
    $("publicCompletions").innerHTML = '<div class="empty">Belum dapat memuat daftar penyelesaian.</div>';
  }
}

async function loadWorkspace() {
  if (!currentUser || !currentProfile || !["kader","admin"].includes(currentProfile.role)) return;
  const [openTaskSnap, assignedTaskSnap] = await Promise.all([
    getDocs(query(collection(db, "tasks"), where("assignedToEmail", "==", ""), where("isPublic", "==", true), limit(100))),
    getDocs(query(collection(db, "tasks"), where("assignedToEmail", "==", (currentUser.email || "").toLowerCase()), limit(100)))
  ]);
  const taskMap = new Map();
  [...openTaskSnap.docs, ...assignedTaskSnap.docs].forEach(d => taskMap.set(d.id, { id:d.id, ...d.data() }));
  cachedTasks = [...taskMap.values()].sort((a,b) => {
    const aa = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
    const bb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
    return bb-aa;
  });
  const reportSnap = await getDocs(query(collection(db, "reports"), where("uid", "==", currentUser.uid), limit(100)));
  cachedReports = reportSnap.docs.map(d => ({ id:d.id, ...d.data() }));
  const approved = cachedReports.filter(r => r.status === "approved");
  const points = approved.reduce((sum, r) => sum + Number(r.awardedPoints || 0), 0);
  $("myTaskCount").textContent = cachedTasks.length;
  $("myDoneCount").textContent = approved.length;
  $("myPoints").textContent = points;
  $("myTasks").innerHTML = cachedTasks.length ? cachedTasks.map(t => {
    const report = cachedReports.find(r => r.taskId === t.id);
    const status = statusLabel(report?.status);
    return `<article class="task-card"><div><h3>${escapeHtml(t.title)}</h3><p>${escapeHtml(t.description)}</p><div class="task-meta"><span class="tag">${Number(t.points || 0)} poin maks.</span><span class="tag ${status[1]}">${status[0]}</span></div></div><button class="btn btn-outline" data-report-task="${t.id}">Laporkan</button></article>`;
  }).join("") : '<div class="empty">Belum ada tugas untuk akunmu. Hubungi admin jika seharusnya sudah mendapat tugas.</div>';
  $("reportTask").innerHTML = '<option value="">Pilih tugas…</option>' + cachedTasks.map(t => `<option value="${t.id}">${escapeHtml(t.title)}</option>`).join("");
  document.querySelectorAll("[data-report-task]").forEach(b => b.addEventListener("click", () => { $("reportTask").value = b.dataset.reportTask; $("reportTask").scrollIntoView({behavior:"smooth",block:"center"}); }));
  $("myReports").innerHTML = cachedReports.length ? cachedReports.map(r => {
    const status = statusLabel(r.status);
    return `<article class="task-card"><div><h3>${escapeHtml(r.taskTitle || "Laporan tugas")}</h3><p>${escapeHtml(r.note || "")}</p><div class="task-meta"><span class="tag ${status[1]}">${status[0]}</span><span class="tag">${Number(r.awardedPoints || 0)} poin</span></div>${r.adminNote ? `<p>Catatan admin: ${escapeHtml(r.adminNote)}</p>` : ""}</div>${r.fileURL ? `<a class="btn btn-outline" href="${escapeHtml(r.fileURL)}" target="_blank" rel="noopener">Buka bukti</a>` : ""}</article>`;
  }).join("") : '<div class="empty">Kamu belum mengirim laporan.</div>';
}

$("reportForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!currentUser || !currentProfile || !["kader","admin"].includes(currentProfile.role)) return showToast("Akun belum disetujui admin.", true);
  const task = cachedTasks.find(t => t.id === $("reportTask").value);
  if (!task) return showToast("Pilih tugas yang valid.", true);
  const file = $("reportFile").files[0];
  if (file && file.size > CONFIG.maxUploadBytes) return showToast("Ukuran file melebihi 5 MB.", true);
  const btn = $("submitReportBtn"); btn.disabled = true; btn.textContent = "Mengirim…";
  try {
    let fileURL = "";
    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const fileRef = ref(storage, `evidence/${currentUser.uid}/${Date.now()}_${safeName}`);
      await uploadBytes(fileRef, file, { contentType: file.type || "application/octet-stream" });
      fileURL = await getDownloadURL(fileRef);
    }
    const existing = cachedReports.find(r => r.taskId === task.id && r.status !== "rejected");
    const reportData = {
      taskId: task.id, taskTitle: task.title, uid: currentUser.uid,
      email: currentUser.email || "", displayName: currentProfile.displayName || currentUser.displayName || "Kader IPM",
      note: $("reportNote").value.trim(), fileURL, status: "pending", awardedPoints: 0,
      adminNote: "", createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    };
    if (existing && existing.status === "pending") await updateDoc(doc(db, "reports", existing.id), reportData);
    else await addDoc(collection(db, "reports"), reportData);
    $("reportForm").reset(); showToast("Laporan terkirim. Tunggu konfirmasi admin.");
    await loadWorkspace(); await loadPublic();
  } catch (err) {
    console.error(err); showToast(`Gagal mengirim laporan: ${err.code || err.message}`, true);
  } finally { btn.disabled = false; btn.textContent = "Kirim laporan"; }
});

$("saveProfileBtn").addEventListener("click", async () => {
  if (!currentUser || !currentProfile) return;
  const name = $("displayName").value.trim();
  if (name.length < 2) return showToast("Nama minimal 2 karakter.", true);
  try {
    await updateDoc(doc(db, "users", currentUser.uid), { displayName: name, updatedAt: serverTimestamp() });
    await updateProfile(currentUser, { displayName: name });
    currentProfile.displayName = name; $("cadreName").textContent = name;
    $("profileStatus").textContent = "Nama tampilan berhasil disimpan.";
    showToast("Profil diperbarui.");
  } catch (e) { console.error(e); showToast(`Gagal menyimpan profil: ${e.code || e.message}`, true); }
});

$("taskForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!isAdmin()) return showToast("Hanya admin yang dapat membuat tugas.", true);
  const title = $("taskTitle").value.trim();
  const description = $("taskDescription").value.trim();
  const points = Number($("taskPoints").value);
  const assignedToEmail = $("taskAssignee").value.trim().toLowerCase();
  if (!title || !description || !Number.isFinite(points) || points < 0 || points > 1000) return showToast("Periksa data tugas.", true);
  try {
    await addDoc(collection(db, "tasks"), {
      title, description, points, assignedToEmail, isPublic: $("taskPublic").checked,
      createdBy: currentUser.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    $("taskForm").reset(); $("taskPoints").value = "10"; $("taskPublic").checked = true;
    showToast("Tugas berhasil diterbitkan."); await loadAdmin(); await loadPublic(); await loadWorkspace();
  } catch (e) { console.error(e); showToast(`Gagal membuat tugas: ${e.code || e.message}`, true); }
});

async function loadAdmin() {
  if (!isAdmin()) return;
  const [reportsSnap, usersSnap, tasksSnap] = await Promise.all([
    getDocs(query(collection(db, "reports"), where("status", "==", "pending"), limit(100))),
    getDocs(query(collection(db, "users"), where("role", "==", "pending"), limit(100))),
    getDocs(query(collection(db, "tasks"), orderBy("createdAt", "desc"), limit(100)))
  ]);
  const reports = reportsSnap.docs.map(d => ({id:d.id,...d.data()}));
  const users = usersSnap.docs.map(d => ({id:d.id,...d.data()}));
  const tasks = tasksSnap.docs.map(d => ({id:d.id,...d.data()}));
  $("pendingCount").textContent = `${reports.length} laporan`;
  $("adminReports").innerHTML = reports.length ? reports.map(r => `
    <article class="task-card"><div><h3>${escapeHtml(r.taskTitle || "Laporan")}</h3><p><strong>${escapeHtml(r.displayName || r.email)}</strong> • ${escapeHtml(r.email || "")}</p><p>${escapeHtml(r.note || "")}</p>
    ${r.fileURL ? `<p><a href="${escapeHtml(r.fileURL)}" target="_blank" rel="noopener">Buka bukti pengerjaan ↗</a></p>` : ""}
    <label for="points-${r.id}">Poin yang diberikan (maks. ${Number((tasks.find(t=>t.id===r.taskId)||{}).points || 0)})</label><input type="number" min="0" max="${Number((tasks.find(t=>t.id===r.taskId)||{}).points || 0)}" value="${Number((tasks.find(t=>t.id===r.taskId)||{}).points || 0)}" id="points-${r.id}">
    <label for="note-${r.id}">Catatan admin (opsional)</label><input id="note-${r.id}" maxlength="500" placeholder="Catatan konfirmasi atau revisi"></div>
    <div class="task-actions"><button class="btn btn-primary" data-approve="${r.id}">Konfirmasi</button><button class="btn btn-outline" data-revision="${r.id}">Minta revisi</button></div></article>`).join("") : '<div class="empty">Tidak ada laporan yang menunggu konfirmasi.</div>';
  document.querySelectorAll("[data-approve]").forEach(b => b.addEventListener("click", () => reviewReport(b.dataset.approve, "approved")));
  document.querySelectorAll("[data-revision]").forEach(b => b.addEventListener("click", () => reviewReport(b.dataset.revision, "revision")));
  $("pendingUsers").innerHTML = users.length ? users.map(u => `<article class="task-card"><div><h3>${escapeHtml(u.displayName || "Kader baru")}</h3><p>${escapeHtml(u.email || "")}</p></div><div class="task-actions"><button class="btn btn-primary" data-user-approve="${u.id}">Setujui kader</button><button class="btn btn-outline" data-user-reject="${u.id}">Tolak</button></div></article>`).join("") : '<div class="empty">Tidak ada pendaftaran yang menunggu.</div>';
  document.querySelectorAll("[data-user-approve]").forEach(b => b.addEventListener("click", () => reviewUser(b.dataset.userApprove, "kader")));
  document.querySelectorAll("[data-user-reject]").forEach(b => b.addEventListener("click", () => reviewUser(b.dataset.userReject, "rejected")));
  $("adminTasks").innerHTML = tasks.length ? tasks.map(t => `<article class="task-card"><div><h3>${escapeHtml(t.title)}</h3><p>${escapeHtml(t.description)}</p><div class="task-meta"><span class="tag">${Number(t.points||0)} poin maks.</span><span class="tag">${t.assignedToEmail ? escapeHtml(t.assignedToEmail) : "Semua kader"}</span></div></div><span class="tag">${t.isPublic === false ? "Privat" : "Publik"}</span></article>`).join("") : '<div class="empty">Belum ada tugas dibuat.</div>';
}

async function reviewReport(reportId, status) {
  if (!isAdmin()) return;
  const pointsEl = $(`points-${reportId}`);
  const points = status === "approved" ? Number(pointsEl?.value || 0) : 0;
  const note = $(`note-${reportId}`)?.value.trim() || "";
  const report = (await getDoc(doc(db, "reports", reportId))).data();
  const task = report ? (await getDoc(doc(db, "tasks", report.taskId))).data() : null;
  if (status === "approved" && (!task || points < 0 || points > Number(task.points || 0))) return showToast("Poin tidak boleh melebihi poin maksimum tugas.", true);
  try {
    await updateDoc(doc(db, "reports", reportId), {
      status, awardedPoints: points, adminNote: note, reviewedBy: currentUser.uid,
      reviewedAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    showToast(status === "approved" ? `Laporan dikonfirmasi: ${points} poin.` : "Laporan dikembalikan untuk revisi.");
    await loadAdmin(); await loadPublic();
  } catch (e) { console.error(e); showToast(`Gagal meninjau laporan: ${e.code || e.message}`, true); }
}

async function reviewUser(uid, role) {
  if (!isAdmin()) return;
  try {
    await updateDoc(doc(db, "users", uid), { role, updatedAt: serverTimestamp(), reviewedBy: currentUser.uid });
    showToast(role === "kader" ? "Akun kader disetujui." : "Pendaftaran ditolak.");
    await loadAdmin();
  } catch (e) { console.error(e); showToast(`Gagal mengubah akses: ${e.code || e.message}`, true); }
}

$("saveSettingsBtn").addEventListener("click", () => {
  if (!isAdmin()) return showToast("Hanya admin yang dapat mengubah identitas.", true);
  const identity = {
    org: $("settingOrg").value.trim(), school: $("settingSchool").value.trim(),
    pc: $("settingPc").value.trim(), title: $("settingTitle").value.trim()
  };
  localStorage.setItem("rit_identity", JSON.stringify(identity));
  applyIdentity(); showToast("Identitas lokal diperbarui di perangkat ini.");
});

applyIdentity();
loadHijriDate();
