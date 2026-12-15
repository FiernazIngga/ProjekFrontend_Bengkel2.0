import { useEffect, useMemo, useState } from "react";
import { downloadSegmentationFile } from "../services/api";

// ==================================================
// 1. HELPER
// ==================================================

function formatNumber(value, digits = 0) {
    if (value === null || value === undefined || value === "") {
        return "-";
    }

    const number = Number(value);

    if (!Number.isFinite(number)) {
        return "-";
    }

    return number.toLocaleString("id-ID", {
        maximumFractionDigits: digits,
    });
}

function buildDistributionFromData(data) {
    const counts = {};

    data.forEach((customer) => {
        const segment = customer?.Segment;

        if (!segment) return;

        counts[segment] = (counts[segment] || 0) + 1;
    });

    return counts;
}

function buildPromotionSuggestion(segmentName, avgRecency, avgFrequency) {
    const name = String(segmentName || "").toLowerCase();

    if (
        name.includes("loyal") ||
        name.includes("champion") ||
        name.includes("setia") ||
        name.includes("vip")
    ) {
        return {
            summary:
                "Pelanggan aktif dengan frekuensi servis tinggi dan kontribusi transaksi besar.",
            promo: "Tawarkan paket member/bundling ganti oli + tune-up berkala dengan prioritas antrean servis.",
            whatsappTemplate:
                "Halo Bapak/Ibu pelanggan setia TRUST Auto Care and Service! Terima kasih telah mempercayakan perawatan kendaraan Anda kepada kami. Khusus bulan ini, nikmati Paket Bundling Ganti Oli + Tune-Up dengan prioritas antrean servis. Balas pesan ini untuk booking jadwal!",
        };
    }

    if (
        name.includes("risk") ||
        name.includes("berisiko") ||
        name.includes("churn") ||
        name.includes("jarang") ||
        name.includes("pasif") ||
        name.includes("lost")
    ) {
        return {
            summary:
                "Pelanggan sudah cukup lama tidak melakukan servis ulang dan berisiko berpindah bengkel.",
            promo: "Berikan voucher diskon jasa servis atau gratis pengecekan kondisi kendaraan (general check-up) untuk menarik kunjungan kembali.",
            whatsappTemplate:
                "Halo dari TRUST Auto Care and Service! Sudah cukup lama kendaraan Anda belum dicek kembali. Dapatkan GRATIS General Check-Up + Diskon Jasa Servis 15% khusus untuk kunjungan Anda minggu ini. Yuk jadwalkan servis Anda sekarang!",
        };
    }

    if (name.includes("baru") || name.includes("new")) {
        return {
            summary:
                "Pelanggan baru yang perlu didorong untuk melakukan kunjungan servis kedua.",
            promo: "Kirimkan reminder servis berkala berikutnya disertai potongan harga ringan untuk penggantian sparepart fast-moving.",
            whatsappTemplate:
                "Halo! Terima kasih telah berkunjung ke TRUST Auto Care and Service. Untuk menjaga performa kendaraan Anda tetap prima, nikmati potongan khusus untuk servis kedua atau penggantian sparepart fast-moving di bengkel kami!",
        };
    }

    if (Number.isFinite(avgRecency) && avgRecency > 90) {
        return {
            summary:
                "Waktu kunjungan terakhir tergolong cukup lama dibanding rata-rata pelanggan aktif.",
            promo: "Tawarkan promo reaktivasi berupa gratis cek kaki-kaki/aki atau diskon servis berkala.",
            whatsappTemplate:
                "Halo dari TRUST Auto Care and Service! Saatnya cek kondisi kendaraan Anda agar tetap aman di perjalanan. Dapatkan promo servis berkala dan pengecekan gratis minggu ini. Hubungi kami untuk booking!",
        };
    }

    if (Number.isFinite(avgFrequency) && avgFrequency >= 3) {
        return {
            summary: "Pelanggan rutin dengan frekuensi servis cukup stabil.",
            promo: "Berikan penawaran paket perawatan berkala dan diskon sparepart pendukung untuk menjaga loyalitas.",
            whatsappTemplate:
                "Halo pelanggan TRUST Auto Care and Service! Nikmati promo spesial paket perawatan berkala dan penawaran menarik untuk sparepart pilihan di bengkel kami bulan ini. Balas pesan ini untuk info lengkap!",
        };
    }

    return {
        summary:
            "Kelompok pelanggan potensial yang dapat ditingkatkan frekuensi servisnya.",
        promo: "Berikan pengingat jadwal ganti oli/servis rutin disertai promo paket servis ringan.",
        whatsappTemplate:
            "Halo dari TRUST Auto Care and Service! Jaga performa kendaraan Anda dengan servis rutin. Dapatkan penawaran spesial paket servis ringan minggu ini. Balas pesan ini untuk reservasi!",
    };
}

function resolveDownloadPath(rawPath, defaultFilename) {
    if (typeof rawPath === "string" && rawPath.trim()) {
        const trimmed = rawPath.trim();

        if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
            return trimmed;
        }

        return `/segmentasi/download/${trimmed}`;
    }

    return `/segmentasi/download/${defaultFilename}`;
}

function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);
}

function downloadCSV(data, filename) {
    if (!data || data.length === 0) {
        throw new Error("Tidak ada data untuk diunduh.");
    }

    const headers = Object.keys(data[0]);

    function escapeCSV(value) {
        let text = String(value ?? "");

        // Mencegah CSV Formula Injection.
        if (typeof value === "string" && /^[\s]*[=+\-@]/.test(text)) {
            text = `'${text}`;
        }

        return `"${text.replace(/"/g, '""')}"`;
    }

    const rows = [
        headers.map(escapeCSV).join(","),
        ...data.map((item) =>
            headers.map((header) => escapeCSV(item[header])).join(","),
        ),
    ];

    const csvContent = "\uFEFF" + rows.join("\r\n");

    const blob = new Blob([csvContent], {
        type: "text/csv;charset=utf-8;",
    });

    triggerBlobDownload(blob, filename);
}

// ==================================================
// 2. KOMPONEN RESULTS
// ==================================================

function Results({ result, onUnauthorized }) {
    const [searchKeyword, setSearchKeyword] = useState("");
    const [selectedSegment, setSelectedSegment] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [loadingDownload, setLoadingDownload] = useState("");
    const [copiedSegment, setCopiedSegment] = useState("");
    const [errorMessage, setErrorMessage] = useState("");

    // Sorting
    const [sortConfig, setSortConfig] = useState({
        key: "",
        direction: "asc",
    });

    // ==================================================
    // 3. NORMALISASI DATA
    // ==================================================

    const customerData = useMemo(() => {
        return Array.isArray(result?.data) ? result.data : [];
    }, [result?.data]);

    const profileData = useMemo(() => {
        return Array.isArray(result?.profil) ? result.profil : [];
    }, [result?.profil]);

    const sparepartData = useMemo(() => {
        return Array.isArray(result?.pola_sparepart)
            ? result.pola_sparepart
            : [];
    }, [result?.pola_sparepart]);

    const distribution = useMemo(() => {
        if (
            result?.distribusi_segmentasi &&
            typeof result.distribusi_segmentasi === "object" &&
            !Array.isArray(result.distribusi_segmentasi) &&
            Object.keys(result.distribusi_segmentasi).length > 0
        ) {
            return result.distribusi_segmentasi;
        }

        if (customerData.length > 0) {
            return buildDistributionFromData(customerData);
        }

        // Jika data pelanggan belum dimuat, gunakan jumlah pelanggan
        // yang tersedia dalam profil cluster.
        const counts = {};

        profileData.forEach((profile) => {
            if (profile?.Segment) {
                counts[profile.Segment] = Number(profile.TotalPelanggan) || 0;
            }
        });

        return counts;
    }, [result, customerData, profileData]);

    const totalCustomers =
        result?.total_pelanggan ??
        (profileData.length > 0
            ? profileData.reduce(
                  (total, profile) =>
                      total + (Number(profile.TotalPelanggan) || 0),
                  0,
              )
            : customerData.length);

    const totalSegments = Object.keys(distribution).length;

    const segmentInsights = useMemo(() => {
        const profileBySegment = {};
        profileData.forEach((profile) => {
            if (profile?.Segment) {
                profileBySegment[profile.Segment] = profile;
            }
        });

        const statsFromCustomers = {};
        customerData.forEach((customer) => {
            const seg = customer?.Segment;
            if (!seg) return;

            if (!statsFromCustomers[seg]) {
                statsFromCustomers[seg] = {
                    count: 0,
                    sumR: 0,
                    sumF: 0,
                    sumM: 0,
                };
            }

            statsFromCustomers[seg].count += 1;
            statsFromCustomers[seg].sumR += Number(customer?.Recency || 0);
            statsFromCustomers[seg].sumF += Number(customer?.Frequency || 0);
            statsFromCustomers[seg].sumM += Number(customer?.Monetary || 0);
        });

        const sparepartBySegment = {};
        sparepartData.forEach((item) => {
            const seg = item?.Segment;
            if (!seg || !item?.NamaItem) return;

            if (!sparepartBySegment[seg]) {
                sparepartBySegment[seg] = [];
            }

            sparepartBySegment[seg].push(item);
        });

        return Object.entries(distribution).map(([segment, total]) => {
            const profile = profileBySegment[segment];
            const stats = statsFromCustomers[segment];
            const count = Number(total) || stats?.count || 0;
            const percentage =
                totalCustomers > 0 ? (count / totalCustomers) * 100 : 0;

            const avgRecency =
                profile?.RataRataRecency ??
                (stats && stats.count > 0 ? stats.sumR / stats.count : null);
            const avgFrequency =
                profile?.RataRataFrequency ??
                (stats && stats.count > 0 ? stats.sumF / stats.count : null);
            const avgMonetary =
                profile?.RataRataMonetary ??
                (stats && stats.count > 0 ? stats.sumM / stats.count : null);

            const suggestion = buildPromotionSuggestion(
                segment,
                avgRecency,
                avgFrequency,
            );

            const sparepartItems = sparepartBySegment[segment]
                ? [...sparepartBySegment[segment]]
                      .sort(
                          (a, b) =>
                              (Number(a?.Peringkat) || Infinity) -
                              (Number(b?.Peringkat) || Infinity),
                      )
                      .slice(0, 5)
                      .map((item) => item.NamaItem)
                      .filter(Boolean)
                      .join(", ")
                : "";

            return {
                segment,
                count,
                percentage,
                avgRecency,
                avgFrequency,
                avgMonetary,
                sparepartPattern:
                    sparepartItems ||
                    profile?.Top5Sparepart ||
                    profile?.PolaSparepart ||
                    profile?.pola_sparepart ||
                    "",
                characteristic:
                    profile?.Karakteristik ||
                    profile?.karakteristik ||
                    suggestion.summary,
                promoRecommendation:
                    profile?.RekomendasiPromosi ||
                    profile?.SaranPromosi ||
                    profile?.rekomendasi_promosi ||
                    suggestion.promo,
                whatsappTemplate: suggestion.whatsappTemplate,
            };
        });
    }, [distribution, profileData, customerData, sparepartData, totalCustomers]);

    const activeInsight = useMemo(() => {
        if (!selectedSegment) return null;
        return (
            segmentInsights.find((item) => item.segment === selectedSegment) ||
            null
        );
    }, [segmentInsights, selectedSegment]);

    const resultDownloadPath =
        customerData.length > 0
            ? resolveDownloadPath(
                  result?.hasil_segmentasi,
                  "hasil_segmentasi_access.csv",
              )
            : null;

    const profileDownloadPath =
        profileData.length > 0 || result?.profil_cluster
            ? resolveDownloadPath(
                  result?.profil_cluster,
                  "profil_cluster_access.csv",
              )
            : null;

    const sparepartDownloadPath =
        sparepartData.length > 0 || result?.file_pola_sparepart
            ? resolveDownloadPath(
                  result?.file_pola_sparepart,
                  "pola_sparepart_access.csv",
              )
            : null;
    // ==================================================
    // 4. FILTER & PAGINATION DATA PELANGGAN
    // ==================================================

    const segmentOptions = useMemo(() => {
        return [
            ...new Set(
                customerData
                    .map((customer) => customer?.Segment)
                    .filter(Boolean),
            ),
        ];
    }, [customerData]);

    const filteredCustomers = useMemo(() => {
        const keyword = searchKeyword.trim().toLowerCase();

        return customerData.filter((customer) => {
            const id = String(customer?.NoPelanggan ?? "").toLowerCase();
            const name = String(customer?.NamaPelanggan ?? "").toLowerCase();
            const segment = String(customer?.Segment ?? "");

            const matchesSearch =
                id.includes(keyword) || name.includes(keyword);

            const matchesSegment =
                !selectedSegment || segment === selectedSegment;

            return matchesSearch && matchesSegment;
        });
    }, [customerData, searchKeyword, selectedSegment]);

    // SORTING DATA PELANGGAN
    const sortedCustomers = useMemo(() => {
        if (!sortConfig.key) return filteredCustomers;

        const numericColumns = ["Recency", "Frequency", "Monetary"];
        const sorted = [...filteredCustomers];

        sorted.sort((a, b) => {
            const valueA = a?.[sortConfig.key];
            const valueB = b?.[sortConfig.key];

            const emptyA =
                valueA === null || valueA === undefined || valueA === "";
            const emptyB =
                valueB === null || valueB === undefined || valueB === "";

            if (emptyA && emptyB) return 0;
            if (emptyA) return 1;
            if (emptyB) return -1;

            let comparison;

            if (numericColumns.includes(sortConfig.key)) {
                const numberA = Number(valueA);
                const numberB = Number(valueB);

                comparison =
                    Number.isFinite(numberA) && Number.isFinite(numberB)
                        ? numberA - numberB
                        : String(valueA).localeCompare(String(valueB), "id", {
                              numeric: true,
                              sensitivity: "base",
                          });
            } else {
                comparison = String(valueA).localeCompare(
                    String(valueB),
                    "id",
                    {
                        numeric: true,
                        sensitivity: "base",
                    },
                );
            }

            return sortConfig.direction === "asc" ? comparison : -comparison;
        });

        return sorted;
    }, [filteredCustomers, sortConfig]);

    // PAGINATION DINAMIS
    const totalPages = Math.max(
        1,
        Math.ceil(sortedCustomers.length / pageSize),
    );

    const safePage = Math.min(currentPage, totalPages);

    const startIndex =
        sortedCustomers.length > 0 ? (safePage - 1) * pageSize : 0;

    const endIndex = Math.min(startIndex + pageSize, sortedCustomers.length);

    const paginatedCustomers = useMemo(() => {
        return sortedCustomers.slice(startIndex, endIndex);
    }, [sortedCustomers, startIndex, endIndex]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchKeyword, selectedSegment, pageSize, result]);

    function handleSegmentSelect(segment) {
        setSelectedSegment(segment);
        setCurrentPage(1);
    }

    // HANDLER SORTING
    function handleSort(key) {
        setSortConfig((previous) => ({
            key,
            direction:
                previous.key === key && previous.direction === "asc"
                    ? "desc"
                    : "asc",
        }));

        setCurrentPage(1);
    }

    function renderSortLabel(key, label) {
        const isActive = sortConfig.key === key;

        const indicator = !isActive
            ? "↕"
            : sortConfig.direction === "asc"
              ? "↑"
              : "↓";

        return (
            <button
                type="button"
                className={`sort-button${isActive ? " is-active" : ""}`}
                onClick={() => handleSort(key)}
                aria-label={`Urutkan berdasarkan ${label}`}
            >
                <span>{label}</span>
                <span className="sort-indicator">{indicator}</span>
            </button>
        );
    }

    // NOMOR HALAMAN

    const visiblePageNumbers = useMemo(() => {
        if (totalPages <= 5) {
            return Array.from({ length: totalPages }, (_, index) => index + 1);
        }

        const pages = new Set([1, totalPages]);

        for (
            let page = Math.max(1, safePage - 1);
            page <= Math.min(totalPages, safePage + 1);
            page++
        ) {
            pages.add(page);
        }

        return [...pages].sort((a, b) => a - b);
    }, [safePage, totalPages]);

    // ==================================================
    // 5. EXPORT & WHATSAPP HELPER
    // ==================================================

    function handleExportFiltered() {
        setErrorMessage("");

        const filename = selectedSegment
            ? `target_promosi_${selectedSegment.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.csv`
            : "hasil_filter_segmentasi.csv";

        try {
            downloadCSV(filteredCustomers, filename);
        } catch (error) {
            setErrorMessage(error.message);
        }
    }

    async function handleCopyTemplate(insight) {
        try {
            await navigator.clipboard.writeText(insight.whatsappTemplate);
            setCopiedSegment(insight.segment);
            setTimeout(() => {
                setCopiedSegment("");
            }, 2000);
        } catch {
            setErrorMessage(
                "Gagal menyalin teks ke clipboard. Silakan salin secara manual.",
            );
        }
    }

    // ==================================================
    // 6. DOWNLOAD FILE BACKEND
    // ==================================================
    async function handleDownload(type) {
        setErrorMessage("");
        setLoadingDownload(type);

        try {
            const downloadConfig = {
                result: {
                    filePath: resultDownloadPath,
                    fallbackData: customerData,
                    fallbackFilename: "hasil_segmentasi_access.csv",
                },
                profile: {
                    filePath: profileDownloadPath,
                    fallbackData: profileData,
                    fallbackFilename: "profil_cluster_access.csv",
                },
                sparepart: {
                    filePath: sparepartDownloadPath,
                    fallbackData: sparepartData,
                    fallbackFilename: "pola_sparepart_access.csv",
                },
            };

            const config = downloadConfig[type];

            if (!config) {
                throw new Error("Jenis file yang akan diunduh tidak valid.");
            }

            const { filePath, fallbackData, fallbackFilename } = config;

            if (result?.source === "fallback-csv") {
                downloadCSV(fallbackData, fallbackFilename);
                return;
            }
            if (!filePath) {
                downloadCSV(fallbackData, fallbackFilename);
                return;
            }

            const downloadedFile = await downloadSegmentationFile(filePath);

            if (!downloadedFile?.blob) {
                throw new Error(
                    "File tidak ditemukan atau respons server kosong.",
                );
            }

            triggerBlobDownload(downloadedFile.blob, fallbackFilename);
        } catch (error) {
            console.error("Download error:", error);

            if (error.status === 401) {
                onUnauthorized?.(
                    "Sesi Anda telah berakhir. Silakan login kembali.",
                );
                return;
            }

            if (error.status === 404) {
                const fallbackConfig = {
                    result: customerData,
                    profile: profileData,
                    sparepart: sparepartData,
                };

                const fallbackData = fallbackConfig[type];

                if (fallbackData?.length > 0) {
                    downloadCSV(
                        fallbackData,
                        `${type === "result" ? "hasil_segmentasi" : type === "profile" ? "profil_cluster" : "pola_sparepart"}_access.csv`,
                    );
                    return;
                }
            }

            setErrorMessage(error.message || "Gagal mengunduh file.");
        } finally {
            setLoadingDownload("");
        }
    }

    // ==================================================
    // 7. TAMPILAN
    // ==================================================

    return (
        <section id="resultSection">
            {/* RESULT HEADING */}
            <div className="result-heading">
                <div>
                    <div className="eyebrow">ANALYSIS RESULT</div>
                    <h2>Hasil Segmentasi</h2>
                    <p>
                        Berikut merupakan hasil pengelompokan pelanggan
                        berdasarkan database yang diproses terakhir.
                    </p>
                </div>

                <span className="result-badge">
                    {result?.source === "fallback-csv"
                        ? "Mode Cadangan (CSV)"
                        : "Selesai"}
                </span>
            </div>

            {/* SUMMARY */}
            <div className="summary-grid">
                <div className="summary-card">
                    <div className="summary-label">Total Pelanggan</div>
                    <div className="summary-value">
                        {formatNumber(totalCustomers)}
                    </div>
                    <div className="summary-description">
                        Pelanggan yang berhasil diproses
                    </div>
                </div>

                <div className="summary-card">
                    <div className="summary-label">Total Segmentasi</div>
                    <div className="summary-value">
                        {formatNumber(totalSegments)}
                    </div>
                    <div className="summary-description">
                        Kelompok pelanggan yang terbentuk
                    </div>
                </div>

                <div className="summary-card">
                    <div className="summary-label">Status Analisis</div>
                    <div className="summary-value status-success">Berhasil</div>
                    <div className="summary-description">
                        Proses segmentasi selesai
                    </div>
                </div>
            </div>

            {/* PENJELASAN SINGKAT METRIK RFM */}
            <div className="rfm-legend" aria-label="Penjelasan Metrik RFM">
                <span>
                    <strong>Recency:</strong> Jarak hari sejak servis terakhir
                    (makin kecil makin baru)
                </span>
                <span>
                    <strong>Frequency:</strong> Jumlah kunjungan/transaksi
                    servis
                </span>
                <span>
                    <strong>Monetary:</strong> Rata-rata/total nilai transaksi
                    pelanggan
                </span>
            </div>

            {/* KARAKTERISTIK & REKOMENDASI PROMOSI PER SEGMEN */}
            <section className="panel">
                <div className="section-heading">
                    <div>
                        <h3>Karakteristik & Rekomendasi Promosi Segmen</h3>
                        <p>
                            Klik salah satu kartu segmen untuk memfilter daftar
                            pelanggan sasaran dan menyiapkan promosi WhatsApp.
                        </p>
                    </div>

                    {selectedSegment && (
                        <button
                            type="button"
                            className="button button-secondary button-sm"
                            onClick={() => handleSegmentSelect("")}
                        >
                            Tampilkan Semua Segmen
                        </button>
                    )}
                </div>

                {segmentInsights.length > 0 ? (
                    <div className="segment-cards-grid">
                        {segmentInsights.map((item) => {
                            const isSelected = selectedSegment === item.segment;

                            return (
                                <button
                                    type="button"
                                    key={item.segment}
                                    className={`segment-card ${isSelected ? "active" : ""}`}
                                    onClick={() =>
                                        handleSegmentSelect(
                                            isSelected ? "" : item.segment,
                                        )
                                    }
                                >
                                    <div className="segment-card-top">
                                        <span className="segment-card-title">
                                            {item.segment}
                                        </span>
                                        <span className="segment-tag">
                                            {formatNumber(item.count)} pelanggan
                                            ({formatNumber(item.percentage, 1)}
                                            %)
                                        </span>
                                    </div>

                                    <div className="segment-bar-track">
                                        <div
                                            className="segment-bar-fill"
                                            style={{
                                                width: `${Math.min(100, Math.max(4, item.percentage))}%`,
                                            }}
                                        />
                                    </div>

                                    <div className="segment-metrics-row">
                                        <span>
                                            Recency:{" "}
                                            <strong>
                                                {formatNumber(
                                                    item.avgRecency,
                                                    1,
                                                )}{" "}
                                                hr
                                            </strong>
                                        </span>
                                        <span>
                                            Frequency:{" "}
                                            <strong>
                                                {formatNumber(
                                                    item.avgFrequency,
                                                    1,
                                                )}
                                                x
                                            </strong>
                                        </span>
                                        <span>
                                            Monetary:{" "}
                                            <strong>
                                                {formatNumber(
                                                    item.avgMonetary,
                                                    0,
                                                )}
                                            </strong>
                                        </span>
                                    </div>

                                    <p className="segment-char-text">
                                        {item.characteristic}
                                    </p>

                                    {item.sparepartPattern && (
                                        <p className="segment-sparepart">
                                            <strong>Pola Sparepart:</strong>{" "}
                                            {item.sparepartPattern}
                                        </p>
                                    )}

                                    <div className="promo-box">
                                        <span className="promo-label">
                                            Saran Promosi
                                        </span>
                                        <p>{item.promoRecommendation}</p>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <p className="empty-state">
                        Belum ada distribusi segmentasi.
                    </p>
                )}
            </section>

            {/* TARGET PROMOSI WHATSAPP MANUAL */}
            {activeInsight && (
                <section className="panel whatsapp-panel">
                    <div className="section-heading">
                        <div>
                            <div className="eyebrow">WHATSAPP PROMOTION</div>
                            <h3>
                                Target Promosi: {activeInsight.segment} (
                                {formatNumber(filteredCustomers.length)}{" "}
                                pelanggan)
                            </h3>
                            <p>{activeInsight.promoRecommendation}</p>
                        </div>

                        <div className="download-actions">
                            <button
                                type="button"
                                className="button button-secondary button-sm"
                                onClick={() =>
                                    handleCopyTemplate(activeInsight)
                                }
                            >
                                {copiedSegment === activeInsight.segment
                                    ? "✓ Pesan Tersalin"
                                    : "Salin Pesan Promosi"}
                            </button>

                            <button
                                type="button"
                                className="button button-primary button-sm"
                                onClick={handleExportFiltered}
                                disabled={filteredCustomers.length === 0}
                            >
                                ↓ Unduh Target CSV
                            </button>
                        </div>
                    </div>

                    <div className="whatsapp-template">
                        <span className="promo-label">
                            Template Pesan WhatsApp (Siap Salin)
                        </span>
                        <p>{activeInsight.whatsappTemplate}</p>
                    </div>
                </section>
            )}

            {/* CUSTOMER DATA */}
            <section className="panel">
                <div className="section-heading">
                    <div>
                        <h3>Data Pelanggan</h3>
                        <p>
                            Cari pelanggan berdasarkan ID, nama, atau jenis
                            segmentasi.
                        </p>
                    </div>
                </div>

                {/* FILTER */}
                <div className="filter-area">
                    <div className="search-box">
                        <span className="search-icon">⌕</span>

                        <input
                            type="search"
                            id="searchInput"
                            placeholder="Cari nama atau ID pelanggan..."
                            value={searchKeyword}
                            onChange={(event) => {
                                setSearchKeyword(event.target.value);
                                setCurrentPage(1);
                            }}
                        />
                    </div>

                    <select
                        id="segmentFilter"
                        value={selectedSegment}
                        onChange={(event) => {
                            setSelectedSegment(event.target.value);
                            setCurrentPage(1);
                        }}
                    >
                        <option value="">Semua Segmentasi</option>

                        {segmentOptions.map((segment) => (
                            <option key={segment} value={segment}>
                                {segment}
                            </option>
                        ))}
                    </select>
                </div>

                {/* TABLE INFORMATION */}
                <div className="table-toolbar">
                    <div className="table-count">
                        Menampilkan{" "}
                        <strong>
                            {formatNumber(
                                sortedCustomers.length > 0 ? startIndex + 1 : 0,
                            )}
                            –{formatNumber(endIndex)}
                        </strong>{" "}
                        dari{" "}
                        <strong>{formatNumber(sortedCustomers.length)}</strong>{" "}
                        pelanggan
                    </div>

                    <div className="table-toolbar-actions">
                        <label className="page-size-control">
                            <span>Tampilkan</span>

                            <select
                                value={pageSize}
                                onChange={(event) =>
                                    setPageSize(Number(event.target.value))
                                }
                            >
                                {[10, 25, 50, 100].map((size) => (
                                    <option key={size} value={size}>
                                        {size}
                                    </option>
                                ))}
                            </select>

                            <span>data</span>
                        </label>

                        <button
                            type="button"
                            className="button button-secondary"
                            onClick={handleExportFiltered}
                            disabled={filteredCustomers.length === 0}
                        >
                            Export Hasil Filter
                        </button>
                    </div>
                </div>

                {/* CUSTOMER TABLE */}
                <div className="table-wrapper">
                    <table>
                        <thead>
                            <tr>
                                <th className="number-column">No</th>

                                <th>
                                    {renderSortLabel(
                                        "NoPelanggan",
                                        "ID Pelanggan",
                                    )}
                                </th>

                                <th>
                                    {renderSortLabel(
                                        "NamaPelanggan",
                                        "Nama Pelanggan",
                                    )}
                                </th>

                                <th className="numeric-column">
                                    {renderSortLabel("Recency", "Recency")}
                                </th>

                                <th className="numeric-column">
                                    {renderSortLabel("Frequency", "Frequency")}
                                </th>

                                <th className="numeric-column">
                                    {renderSortLabel("Monetary", "Monetary")}
                                </th>

                                <th>Segmentasi</th>
                            </tr>
                        </thead>

                        <tbody id="customerTable">
                            {paginatedCustomers.length > 0 ? (
                                paginatedCustomers.map((customer, index) => (
                                    <tr
                                        key={`${customer.NoPelanggan ?? "customer"}-${startIndex + index}`}
                                    >
                                        <td className="number-column">
                                            {startIndex + index + 1}
                                        </td>

                                        <td>{customer.NoPelanggan ?? "-"}</td>

                                        <td className="customer-name-cell">
                                            {customer.NamaPelanggan ?? "-"}
                                        </td>

                                        <td className="numeric-column">
                                            {formatNumber(customer.Recency)}
                                        </td>

                                        <td className="numeric-column">
                                            {formatNumber(customer.Frequency)}
                                        </td>

                                        <td className="numeric-column">
                                            {formatNumber(customer.Monetary, 2)}
                                        </td>

                                        <td>
                                            <span className="segment-tag">
                                                {customer.Segment ?? "-"}
                                            </span>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan="7" className="empty-state">
                                        {customerData.length === 0
                                            ? "Belum ada data segmentasi."
                                            : "Pelanggan tidak ditemukan."}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {/* PAGINATION */}
                {sortedCustomers.length > 0 && (
                    <div className="pagination">
                        <div className="pagination-info">
                            Halaman <strong>{safePage}</strong> dari{" "}
                            <strong>{totalPages}</strong>
                        </div>

                        <div className="pagination-controls">
                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() => setCurrentPage(1)}
                                disabled={safePage === 1}
                            >
                                «
                            </button>

                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() =>
                                    setCurrentPage((page) =>
                                        Math.max(1, page - 1),
                                    )
                                }
                                disabled={safePage === 1}
                            >
                                ‹
                            </button>

                            {visiblePageNumbers.map((page, index) => {
                                const previousPage =
                                    visiblePageNumbers[index - 1];

                                return (
                                    <span
                                        className="pagination-page-group"
                                        key={page}
                                    >
                                        {previousPage &&
                                            page - previousPage > 1 && (
                                                <span className="pagination-ellipsis">
                                                    …
                                                </span>
                                            )}

                                        <button
                                            type="button"
                                            className={`pagination-button ${
                                                safePage === page
                                                    ? "active"
                                                    : ""
                                            }`}
                                            onClick={() => setCurrentPage(page)}
                                            aria-current={
                                                safePage === page
                                                    ? "page"
                                                    : undefined
                                            }
                                        >
                                            {page}
                                        </button>
                                    </span>
                                );
                            })}

                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() =>
                                    setCurrentPage((page) =>
                                        Math.min(totalPages, page + 1),
                                    )
                                }
                                disabled={safePage === totalPages}
                            >
                                ›
                            </button>

                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() => setCurrentPage(totalPages)}
                                disabled={safePage === totalPages}
                            >
                                »
                            </button>
                        </div>
                    </div>
                )}
            </section>

            {/* CLUSTER PROFILE */}
            <section className="panel">
                <div className="section-heading">
                    <div>
                        <h3>Profil Cluster</h3>
                        <p>
                            Karakteristik rata-rata pelanggan pada setiap
                            cluster.
                        </p>
                    </div>
                </div>

                <div className="table-wrapper">
                    <table>
                        <thead>
                            <tr>
                                <th>Cluster</th>
                                <th>Segmentasi</th>
                                <th>Total Pelanggan</th>
                                <th>Rata-rata Recency</th>
                                <th>Rata-rata Frequency</th>
                                <th>Rata-rata Monetary</th>
                                <th>Rata-rata Nilai Transaksi</th>
                                <th>Median Nilai Transaksi</th>
                                <th>Proporsi Sparepart (%)</th>
                                <th>Rata-rata Item / Servis</th>
                                <th>Top 3 Kategori</th>
                                <th>Top 5 Sparepart</th>
                            </tr>
                        </thead>

                        <tbody id="profileTable">
                            {profileData.length > 0 ? (
                                profileData.map((profile, index) => (
                                    <tr
                                        key={`${profile.Cluster ?? "cluster"}-${index}`}
                                    >
                                        <td>{profile.Cluster ?? "-"}</td>
                                        <td>{profile.Segment ?? "-"}</td>

                                        <td>
                                            {formatNumber(
                                                profile.TotalPelanggan,
                                            )}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                profile.RataRataRecency,
                                                2,
                                            )}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                profile.RataRataFrequency,
                                                2,
                                            )}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                profile.RataRataMonetary,
                                                2,
                                            )}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                profile.RataRataNilaiTransaksi,
                                                2,
                                            )}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                profile.MedianNilaiTransaksi,
                                                2,
                                            )}
                                        </td>

                                        <td>
                                            {profile.ProporsiBelanjaSparepart !=
                                            null
                                                ? `${formatNumber(
                                                      profile.ProporsiBelanjaSparepart,
                                                      2,
                                                  )}%`
                                                : "-"}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                profile.RataRataItemPerServis,
                                                2,
                                            )}
                                        </td>

                                        <td>{profile.Top3Kategori ?? "-"}</td>

                                        <td className="wrap-cell">
                                            {profile.Top5Sparepart ?? "-"}
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan="12" className="empty-state">
                                        Belum ada profil cluster.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </section>

            {/* SPAREPART PATTERNS */}
            <section className="panel">
                <div className="section-heading">
                    <div>
                        <h3>Pola Pembelian Sparepart per Segmen</h3>
                        <p>
                            Daftar 5 sparepart paling sering dibeli pada
                            masing-masing segmen pelanggan.
                        </p>
                    </div>
                </div>

                <div className="table-wrapper">
                    <table>
                        <thead>
                            <tr>
                                <th>Cluster</th>
                                <th>Segmentasi</th>
                                <th>Peringkat</th>
                                <th>Kode Item</th>
                                <th>Nama Sparepart</th>
                                <th>Kategori (Jenis)</th>
                                <th>Frekuensi Transaksi</th>
                                <th>Total Qty</th>
                                <th>Total Penjualan (Rp)</th>
                            </tr>
                        </thead>

                        <tbody id="sparepartTable">
                            {sparepartData.length > 0 ? (
                                sparepartData.map((item, index) => (
                                    <tr
                                        key={`${item.Cluster ?? "cl"}-${item.NoItem ?? "item"}-${index}`}
                                    >
                                        <td>{item.Cluster ?? "-"}</td>
                                        <td>{item.Segment ?? "-"}</td>
                                        <td>{formatNumber(item.Peringkat)}</td>
                                        <td>{item.NoItem ?? "-"}</td>
                                        <td>{item.NamaItem ?? "-"}</td>
                                        <td>{item.Jenis ?? "-"}</td>

                                        <td>
                                            {formatNumber(
                                                item.FrekuensiTransaksi,
                                            )}
                                        </td>

                                        <td>
                                            {formatNumber(item.TotalQty, 2)}
                                        </td>

                                        <td>
                                            {formatNumber(
                                                item.TotalPenjualan,
                                                2,
                                            )}
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan="9" className="empty-state">
                                        Belum ada data pola sparepart.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </section>

            {/* DOWNLOAD */}
            <section className="panel">
                <div className="section-heading">
                    <div>
                        <h3>Export Hasil Analisis</h3>
                        <p>
                            Unduh hasil segmentasi pelanggan dan profil cluster
                            dalam format CSV.
                        </p>
                    </div>
                </div>

                {errorMessage && (
                    <div className="error-message" role="alert">
                        {errorMessage}
                    </div>
                )}

                <div className="download-actions">
                    <button
                        type="button"
                        id="downloadResult"
                        className="button button-primary"
                        disabled={
                            loadingDownload !== "" || customerData.length === 0
                        }
                        onClick={() => handleDownload("result")}
                    >
                        {loadingDownload === "result"
                            ? "Mengunduh..."
                            : "↓ Hasil Segmentasi"}
                    </button>

                    <button
                        type="button"
                        id="downloadProfile"
                        className="button button-secondary"
                        disabled={
                            loadingDownload !== "" || profileData.length === 0
                        }
                        onClick={() => handleDownload("profile")}
                    >
                        {loadingDownload === "profile"
                            ? "Mengunduh..."
                            : "↓ Profil Cluster"}
                    </button>
                    <button
                        type="button"
                        id="downloadSparepart"
                        className="button button-secondary"
                        disabled={
                            loadingDownload !== "" || sparepartData.length === 0
                        }
                        onClick={() => handleDownload("sparepart")}
                    >
                        {loadingDownload === "sparepart"
                            ? "Mengunduh..."
                            : "↓ Pola Sparepart"}
                    </button>
                </div>
            </section>
        </section>
    );
}

export default Results;
