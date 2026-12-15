// KONFIGURASI BACKEND
const API_BASE_URL =
    import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

const STORAGE_TOKEN_KEY = "bengkel2_access_token";
const STORAGE_EMAIL_KEY = "bengkel2_user_email";

// 1. MANAJEMEN SESSION
export function getToken() {
    return localStorage.getItem(STORAGE_TOKEN_KEY);
}

export function getUserEmail() {
    return localStorage.getItem(STORAGE_EMAIL_KEY);
}

export function saveSession(token, email) {
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
    localStorage.setItem(STORAGE_EMAIL_KEY, email);
}

export function clearSession() {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_EMAIL_KEY);
}

// 2. FUNGSI DASAR REQUEST API
async function apiRequest(path, options = {}) {
    const { method = "GET", body, auth = false, headers = {} } = options;

    const requestHeaders = { ...headers };

    // Tambahkan token jika endpoint membutuhkan autentikasi.
    if (auth) {
        const token = getToken();

        if (!token) {
            throw new Error(
                "Sesi login tidak ditemukan. Silakan login kembali.",
            );
        }

        requestHeaders.Authorization = `Bearer ${token}`;
    }

    // FormData tidak boleh diberi Content-Type secara manual.
    let requestBody = body;

    if (body && !(body instanceof FormData) && typeof body !== "string") {
        requestHeaders["Content-Type"] = "application/json";
        requestBody = JSON.stringify(body);
    }

    let response;

    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            method,
            headers: requestHeaders,
            body: requestBody,
        });
    } catch {
        throw new Error(
            "Tidak dapat terhubung ke server. Periksa koneksi internet atau pastikan backend sedang berjalan.",
        );
    }

    // Baca respons server.
    const contentType = response.headers.get("content-type") || "";

    let result;

    if (contentType.includes("application/json")) {
        result = await response.json();
    } else {
        result = await response.text();
    }

    // Tangani respons gagal.
    if (!response.ok) {
        let message = `Request gagal dengan status ${response.status}`;

        if (typeof result === "string" && result) {
            message = result;
        } else if (typeof result === "object" && result !== null) {
            const detail = result.detail;

            if (Array.isArray(detail)) {
                // FastAPI mengirim array detail untuk error validasi 422.
                message = detail
                    .map((item) => {
                        const field = item.loc?.at(-1);
                        const fieldName =
                            field === "password"
                                ? "Password"
                                : field === "email"
                                  ? "Email"
                                  : field;

                        if (item.type === "string_too_short") {
                            return `${fieldName} minimal ${item.ctx?.min_length} karakter.`;
                        }

                        if (item.type === "missing") {
                            return `${fieldName} wajib diisi.`;
                        }

                        return item.msg || "Data yang dimasukkan tidak valid.";
                    })
                    .join(" ");
            } else if (typeof detail === "string") {
                message = detail;
            } else {
                message = result.message || result.error || message;
            }
        }

        const error = new Error(message);
        error.status = response.status;

        throw error;
    }

    return result;
}

// 3. AUTENTIKASI
export function login(data) {
    return apiRequest("/auth/login", {
        method: "POST",
        body: data,
    });
}

export function initializeAccount(data) {
    return apiRequest("/auth/initialize", {
        method: "POST",
        body: data,
    });
}

export function logout() {
    return apiRequest("/auth/logout", {
        method: "POST",
        auth: true,
    });
}

export function changeCredentials(data) {
    return apiRequest("/auth/change-credentials", {
        method: "PATCH",
        body: data,
        auth: true,
    });
}

// 4. SEGMENTASI PELANGGAN
export function uploadDatabase(file) {
    const formData = new FormData();
    formData.append("file", file);

    return apiRequest("/segmentasi/", {
        method: "POST",
        body: formData,
        auth: true,
    });
}

export function getLatestSegmentation() {
    return apiRequest("/segmentasi/hasil-terakhir", {
        auth: true,
    });
}

// 5. DOWNLOAD HASIL

export async function downloadSegmentationFile(filePath) {
    const token = getToken();

    if (!token) {
        throw new Error("Sesi login tidak ditemukan. Silakan login kembali.");
    }

    let downloadUrl;

    if (/^https?:\/\//i.test(filePath)) {
        downloadUrl = filePath;
    } else if (filePath.startsWith("/")) {
        downloadUrl = `${API_BASE_URL}${filePath}`;
    } else {
        downloadUrl = `${API_BASE_URL}/segmentasi/download/${encodeURIComponent(filePath)}`;
    }

    let response;

    try {
        response = await fetch(downloadUrl, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    } catch {
        throw new Error(
            "Tidak dapat terhubung ke server untuk mengunduh file.",
        );
    }

    if (!response.ok) {
        const error = new Error(
            `Gagal mengunduh file. Status: ${response.status}`,
        );

        error.status = response.status;

        throw error;
    }

    const blob = await response.blob();

    const disposition = response.headers.get("Content-Disposition") || "";

    const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i);

    let filename = match?.[1] || "hasil_segmentasi.csv";

    try {
        filename = decodeURIComponent(filename);
    } catch {
        // Gunakan nama file asli jika decoding gagal.
    }

    return {
        blob,
        filename,
    };
}
