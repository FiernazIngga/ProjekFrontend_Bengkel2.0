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
    const [loadingDownload, setLoadingDownload] = useState("");
    const [errorMessage, setErrorMessage] = useState("");

    // Sorting
    const [sortConfig, setSortConfig] = useState({
        key: "",
        direction: "asc",
    });

    // Pagination
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    // ==================================================
    // 3. NORMALISASI DATA
    // ==================================================

    const customerData = useMemo(() => {
        return Array.isArray(result?.data) ? result.data : [];
    }, [result]);

    const profileData = useMemo(() => {
        return Array.isArray(result?.profil) ? result.profil : [];
    }, [result]);

    const sparepartData = useMemo(() => {
        return Array.isArray(result?.pola_sparepart) ? result.pola_sparepart : [];
    }, [result]);    

    const distribution =
        result?.distribusi_segmentasi &&
        typeof result.distribusi_segmentasi === "object" &&
        !Array.isArray(result.distribusi_segmentasi)
            ? result.distribusi_segmentasi
            : buildDistributionFromData(customerData);

    const totalCustomers = result?.total_pelanggan ?? customerData.length;

    const totalSegments = Object.keys(distribution).length;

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
    // 4. FILTER DATA PELANGGAN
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

    // ==================================================
    // SORTING DATA PELANGGAN
    // ==================================================

    const sortedCustomers = useMemo(() => {
        if (!sortConfig.key) return filteredCustomers;

        const numericColumns = ["Recency", "Frequency", "Monetary"];

        const sorted = [...filteredCustomers];

        sorted.sort((a, b) => {
            const valueA = a?.[sortConfig.key];
            const valueB = b?.[sortConfig.key];

            const emptyA = valueA === null || valueA === undefined || valueA === "";
            const emptyB = valueB === null || valueB === undefined || valueB === "";

            // Nilai kosong selalu berada di bawah.
            if (emptyA && emptyB) return 0;
            if (emptyA) return 1;
            if (emptyB) return -1;

            let comparison;

            if (numericColumns.includes(sortConfig.key)) {
                const numberA = Number(valueA);
                const numberB = Number(valueB);

                comparison = Number.isFinite(numberA) && Number.isFinite(numberB)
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
                    }
                );
            }

            return sortConfig.direction === "asc"
                ? comparison
                : -comparison;
        });

        return sorted;
    }, [filteredCustomers, sortConfig]);

    // ==================================================
    // PAGINATION
    // ==================================================

    const totalPages = Math.max(
        1,
        Math.ceil(sortedCustomers.length / pageSize)
    );

    const safeCurrentPage = Math.min(currentPage, totalPages);

    const startIndex = sortedCustomers.length > 0
        ? (safeCurrentPage - 1) * pageSize
        : 0;

    const endIndex = Math.min(
        startIndex + pageSize,
        sortedCustomers.length
    );

    const paginatedCustomers = useMemo(() => {
        return sortedCustomers.slice(startIndex, endIndex);
    }, [sortedCustomers, startIndex, endIndex]);

    // Reset halaman ketika pencarian atau filter berubah.
    useEffect(() => {
        setCurrentPage(1);
    }, [searchKeyword, selectedSegment, pageSize, result]);

    // Mengubah urutan sorting.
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

    // Menampilkan indikator sorting.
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
                <span className="sort-indicator">
                    {indicator}
                </span>
            </button>
        );
    }

    // Nomor halaman yang ditampilkan.
    const visiblePageNumbers = useMemo(() => {
        if (totalPages <= 5) {
            return Array.from(
                { length: totalPages },
                (_, index) => index + 1
            );
        }

        const pages = new Set([1, totalPages]);

        for (
            let page = Math.max(1, safeCurrentPage - 1);
            page <= Math.min(totalPages, safeCurrentPage + 1);
            page++
        ) {
            pages.add(page);
        }

        return [...pages].sort((a, b) => a - b);
    }, [safeCurrentPage, totalPages]);

    // ==================================================
    // 5. EXPORT HASIL FILTER
    // ==================================================

    function handleExportFiltered() {
        setErrorMessage("");

        try {
            downloadCSV(filteredCustomers, "hasil_filter_segmentasi.csv");
        } catch (error) {
            setErrorMessage(error.message);
        }
    }

    // ==================================================
    // 6. DOWNLOAD FILE BACKEND
    // ==================================================

   
    async function handleDownload(type) {
        setErrorMessage("");
        setLoadingDownload(type);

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
            setErrorMessage("Jenis file yang akan diunduh tidak valid.");
            setLoadingDownload("");
            return;
        }

        const { filePath, fallbackData, fallbackFilename } = config;

        try {
            // Jika path backend tidak tersedia, unduh data dari frontend.
            if (!filePath) {
                downloadCSV(fallbackData, fallbackFilename);
                return;
            }

            // Ambil file dari backend.
            const downloadedFile = await downloadSegmentationFile(filePath);

            // Unduh satu kali menggunakan nama file yang sesuai.
            triggerBlobDownload(
                downloadedFile.blob,
                fallbackFilename
            );

        } catch (error) {
            if (error.status === 401) {
                onUnauthorized?.(
                    "Sesi Anda telah berakhir. Silakan login kembali."
                );
                return;
            }

            // Jika file backend tidak ditemukan, gunakan data frontend.
            if (error.status === 404 && fallbackData.length > 0) {
                downloadCSV(fallbackData, fallbackFilename);
                return;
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
    <div className="container">  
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

                <span className="result-badge">Selesai</span>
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

            {/* DISTRIBUTION */}
            <section className="panel">
                <div className="section-heading">
                    <div>
                        <h3>Distribusi Segmentasi</h3>

                        <p>Jumlah pelanggan berdasarkan setiap kelompok.</p>
                    </div>
                </div>

                <div className="distribution-grid">
                    {Object.entries(distribution).length > 0 ? (
                        Object.entries(distribution).map(([segment, total]) => (
                            <div className="distribution-item" key={segment}>
                                <p>{segment}</p>

                                <strong>{formatNumber(total)}</strong>
                            </div>
                        ))
                    ) : (
                        <p className="empty-state">
                            Belum ada distribusi segmentasi.
                        </p>
                    )}
                </div>
            </section>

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
                            onChange={(event) =>
                                setSearchKeyword(event.target.value)
                            }
                        />
                    </div>

                    <select
                        id="segmentFilter"
                        value={selectedSegment}
                        onChange={(event) =>
                            setSelectedSegment(event.target.value)
                        }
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
                            {formatNumber(sortedCustomers.length > 0 ? startIndex + 1 : 0)}
                            {"–"}
                            {formatNumber(endIndex)}
                        </strong>{" "}
                        dari <strong>{formatNumber(sortedCustomers.length)}</strong> pelanggan
                    </div>

                    <div className="table-toolbar-actions">
                        <label className="page-size-control">
                            <span>Tampilkan</span>

                            <select
                                value={pageSize}
                                onChange={(event) => {
                                    setPageSize(Number(event.target.value));
                                }}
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
                                    {renderSortLabel("NoPelanggan", "ID Pelanggan")}
                                </th>

                                <th>
                                    {renderSortLabel("NamaPelanggan", "Nama Pelanggan")}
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

                                <th>
                                    Segmentasi
                                </th>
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

                                        <td>
                                            {customer.NoPelanggan ?? "-"}
                                        </td>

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
                            Halaman <strong>{safeCurrentPage}</strong> dari{" "}
                            <strong>{totalPages}</strong>
                        </div>

                        <div className="pagination-controls">

                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() => setCurrentPage(1)}
                                disabled={safeCurrentPage === 1}
                            >
                                «
                            </button>

                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() =>
                                    setCurrentPage((page) => Math.max(1, page - 1))
                                }
                                disabled={safeCurrentPage === 1}
                            >
                                ‹
                            </button>

                            {visiblePageNumbers.map((page, index) => {
                                const previousPage = visiblePageNumbers[index - 1];

                                return (
                                    <span
                                        className="pagination-page-group"
                                        key={page}
                                    >
                                        {previousPage && page - previousPage > 1 && (
                                            <span className="pagination-ellipsis">
                                                …
                                            </span>
                                        )}

                                        <button
                                            type="button"
                                            className={`pagination-button ${
                                                safeCurrentPage === page ? "active" : ""
                                            }`}
                                            onClick={() => setCurrentPage(page)}
                                            aria-current={
                                                safeCurrentPage === page ? "page" : undefined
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
                                        Math.min(totalPages, page + 1)
                                    )
                                }
                                disabled={safeCurrentPage === totalPages}
                            >
                                ›
                            </button>

                            <button
                                type="button"
                                className="pagination-button"
                                onClick={() => setCurrentPage(totalPages)}
                                disabled={safeCurrentPage === totalPages}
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
                                                    2
                                            )}
                                                
                                        </td>
                                        <td>
                                            {formatNumber(
                                                profile.MedianNilaiTransaksi,
                                                2,
                                            )}
                                        </td>
                                        <td>
                                            {profile.ProporsiBelanjaSparepart != null
                                                ? `${formatNumber(profile.ProporsiBelanjaSparepart, 2)}%`
                                                : "-"}
                                        </td>
                                        <td>
                                            {formatNumber(
                                                    profile.RataRataItemPerServis, 
                                                    2
                                            )}   
                                        </td>
                                        <td>
                                            {
                                                profile.Top3Kategori ?? "-"
                                            }   
                                        </td>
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
                                        <td>{formatNumber(item.TotalQty, 2)}</td>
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
                        disabled={loadingDownload !== "" || sparepartData.length === 0}
                        onClick={() => handleDownload("sparepart")}
                    >
                        {loadingDownload === "sparepart" ? "Mengunduh..." : "↓ Pola Sparepart"}
                    </button>
                </div>
            </section>
        </section>
    </div>
    );
}

export default Results;
