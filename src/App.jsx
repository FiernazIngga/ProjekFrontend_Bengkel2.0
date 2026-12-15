import { useCallback, useEffect, useState } from "react";

import Header from "./components/Header";
import Footer from "./components/Footer";
import Auth from "./components/Auth";
import UploadPanel from "./components/UploadPanel";
import Results from "./components/Result";
import AccountSettings from "./components/AccountSettings";

import {
    getToken,
    getUserEmail,
    saveSession,
    clearSession,
    logout,
    getLatestSegmentation,
} from "./services/api";

function App() {
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [email, setEmail] = useState("");
    const [result, setResult] = useState(null);
    const [isCheckingSession, setIsCheckingSession] = useState(true);
    const [globalError, setGlobalError] = useState("");
    const [showAccountSettings, setShowAccountSettings] = useState(false);

    // LETAKKAN useEffect DI SINI
    useEffect(() => {
        console.log("HASIL STATE TERBARU:", {
            data: result?.data?.length,
            profil: result?.profil?.length,
            pola_sparepart: result?.pola_sparepart?.length,
            contohSparepart: result?.pola_sparepart?.slice(0, 2),
        });
    }, [result]);

    // Mengakhiri sesi lokal.
    const handleSessionExpired = useCallback((message = "") => {
        clearSession();
        setIsAuthenticated(false);
        setEmail("");
        setResult(null);

        if (message) {
            setGlobalError(message);
        }
    }, []);

    // Memeriksa sesi ketika aplikasi pertama kali dibuka.
    useEffect(() => {
        async function initializeApp() {
            const token = getToken();
            const savedEmail = getUserEmail();

            if (!token) {
                setIsCheckingSession(false);
                return;
            }

            setEmail(savedEmail || "");
            setIsAuthenticated(true);

            try {
                const latestResult = await getLatestSegmentation();

                if (latestResult && Array.isArray(latestResult.data)) {
                    setResult(latestResult);
                }
            } catch (error) {
                console.error("LOAD LATEST RESULT:", error);

                if (error.status === 401) {
                    handleSessionExpired(
                        "Sesi Anda telah berakhir. Silakan login kembali.",
                    );
                }
            } finally {
                setIsCheckingSession(false);
            }
        }

        initializeApp();
    }, [handleSessionExpired]);

    async function handleLoginSuccess(loginResult, loginEmail) {
        const token = loginResult.access_token;

        saveSession(token, loginEmail);

        setEmail(loginEmail);
        setIsAuthenticated(true);
        setResult(null);
        setGlobalError("");

        // Ambil kembali hasil segmentasi terakhir dari backend.
        try {
            const latestResult = await getLatestSegmentation();

            if (latestResult && Array.isArray(latestResult.data)) {
                setResult(latestResult);
            }
        } catch (error) {
            console.error("LOAD LATEST RESULT AFTER LOGIN:", error);

            if (error.status === 401) {
                handleSessionExpired(
                    "Sesi tidak valid. Silakan login kembali.",
                );
            }
        }
    }

    // Berhasil upload database.

    function handleUploadSuccess(uploadResult, options = {}) {
        if (!options.merge) {
            setResult(uploadResult);
            setGlobalError("");
            return;
        }
        console.log("DATA YANG BARU DIMUAT:", uploadResult);
        setResult((previous) => {
            console.log("DATA SEBELUM MERGE:", previous);
            const current = previous || {};

            const merged = {
                ...current,
                source: "fallback-csv",
            };

            // Hanya perbarui bagian yang benar-benar dikirim.
            if (Array.isArray(uploadResult.data)) {
                merged.data = uploadResult.data;
                merged.total_pelanggan =
                    uploadResult.total_pelanggan ?? uploadResult.data.length;

                merged.distribusi_segmentasi =
                    uploadResult.distribusi_segmentasi ?? {};
            }

            if (Array.isArray(uploadResult.profil)) {
                merged.profil = uploadResult.profil;
            }

            if (Array.isArray(uploadResult.pola_sparepart)) {
                merged.pola_sparepart = uploadResult.pola_sparepart;
            }

            return merged;
        });

        setGlobalError("");
    }

    // Logout.
    async function handleLogout() {
        try {
            await logout();
        } catch (error) {
            console.error("LOGOUT ERROR:", error);
        } finally {
            handleSessionExpired();
        }
    }

    function handleOpenAccountSettings() {
        setGlobalError("");
        setShowAccountSettings(true);
    }

    function handleCredentialsUpdated({
        requiresRelogin,
        email: updatedEmail,
    }) {
        if (!requiresRelogin) {
            saveSession(getToken(), updatedEmail);
            setEmail(updatedEmail);
            setGlobalError("");
            return;
        }

        clearSession();
        setIsAuthenticated(false);
        setShowAccountSettings(false);
        setResult(null);
        setEmail(updatedEmail);

        setGlobalError(
            "Kredensial berhasil diperbarui. Silakan login kembali dengan email dan password baru.",
        );
    }

    if (isCheckingSession) {
        return (
            <main className="app-container">
                <div className="loading-screen">Memeriksa sesi pengguna...</div>
            </main>
        );
    }

    return (
        <div className="app-container">
            <Header
                email={email}
                isAuthenticated={isAuthenticated}
                onLogout={handleLogout}
            />

            {isAuthenticated && (
                <nav className="subnav" aria-label="Navigasi Utama">
                    <div className="subnav-inner">
                        <button
                            type="button"
                            className={`subnav-tab ${!showAccountSettings ? "active" : ""}`}
                            onClick={() => {
                                setGlobalError("");
                                setShowAccountSettings(false);
                            }}
                        >
                            Segmentasi Pelanggan
                        </button>

                        <button
                            type="button"
                            id="accountSettingsButton"
                            className={`subnav-tab ${showAccountSettings ? "active" : ""}`}
                            aria-expanded={showAccountSettings}
                            onClick={handleOpenAccountSettings}
                        >
                            Pengaturan Akun
                        </button>
                    </div>
                </nav>
            )}

            <main className="main-content">
                {globalError && (
                    <div className="message error" role="alert">
                        {globalError}
                    </div>
                )}

                {!isAuthenticated ? (
                    <Auth
                        onLoginSuccess={handleLoginSuccess}
                        initialEmail={email}
                    />
                ) : showAccountSettings ? (
                    <AccountSettings
                        key={email}
                        email={email}
                        onBack={() => setShowAccountSettings(false)}
                        onUnauthorized={handleSessionExpired}
                        onCredentialsUpdated={handleCredentialsUpdated}
                    />
                ) : (
                    <>
                        <section className="welcome">
                            <div className="eyebrow">CUSTOMER ANALYTICS</div>
                            <h2>Segmentasi Pelanggan</h2>
                            <p>
                                Analisis dan kelompokkan pelanggan bengkel
                                berdasarkan perilaku transaksi menggunakan
                                metode RFM dan K-Means.
                            </p>
                        </section>

                        <UploadPanel onUploadSuccess={handleUploadSuccess} />

                        {result && (
                            <Results
                                result={result}
                                onUnauthorized={handleSessionExpired}
                            />
                        )}
                    </>
                )}
            </main>

            <Footer />
        </div>
    );
}

export default App;
