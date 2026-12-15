import { useRef, useState } from "react";
import { uploadDatabase } from "../services/api";

function parseCSV(text) {
    const cleaned = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let value = "";
    let inQuotes = false;

    for (let i = 0; i < cleaned.length; i++) {
        const char = cleaned[i];
        const next = cleaned[i + 1];

        if (char === '"') {
            if (inQuotes && next === '"') {
                value += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (char === "," && !inQuotes) {
            row.push(value.trim());
            value = "";
        } else if ((char === "\n" || char === "\r") && !inQuotes) {
            if (char === "\r" && next === "\n") i++;

            row.push(value.trim());

            if (row.some((item) => item !== "")) {
                rows.push(row);
            }

            row = [];
            value = "";
        } else {
            value += char;
        }
    }

    row.push(value.trim());

    if (row.some((item) => item !== "")) {
        rows.push(row);
    }

    if (inQuotes) {
        throw new Error(
            "Format CSV tidak valid: tanda kutip tidak berpasangan.",
        );
    }

    if (rows.length < 2) {
        throw new Error("File CSV tidak memiliki data.");
    }

    const headers = rows[0].map((header) => header.trim());

    return rows.slice(1).map((values) => {
        const item = {};

        headers.forEach((header, index) => {
            item[header] = values[index] ?? "";
        });

        return item;
    });
}

function detectBackupType(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error("File cadangan tidak memiliki data.");
    }

    const columns = Object.keys(rows[0]);

    if (
        columns.includes("NoPelanggan") ||
        columns.includes("id_pelanggan") ||
        columns.includes("NamaPelanggan") ||
        columns.includes("nama_pelanggan")
    ) {
        return "customer";
    }

    if (
        columns.includes("RataRataRecency") &&
        columns.includes("RataRataFrequency") &&
        columns.includes("TotalPelanggan")
    ) {
        return "profile";
    }

    if (
        columns.includes("NoItem") &&
        columns.includes("NamaItem") &&
        columns.includes("FrekuensiTransaksi")
    ) {
        return "sparepart";
    }

    throw new Error(
        "Jenis file CSV/JSON tidak dikenali. Pastikan file berisi data pelanggan, profil cluster, atau pola sparepart.",
    );
}

function convertBackupRows(rows, type) {
    if (type === "customer") {
        return rows.map((row) => ({
            ...row,
            NoPelanggan: row.NoPelanggan ?? row.id_pelanggan ?? "-",
            NamaPelanggan: row.NamaPelanggan ?? row.nama_pelanggan ?? "-",
            Recency: Number(row.Recency ?? 0),
            Frequency: Number(row.Frequency ?? 0),
            Monetary: Number(row.Monetary ?? 0),
            Segment: row.Segment ?? row.Segmentasi ?? "Lainnya",
        }));
    }

    if (type === "profile") {
        return rows.map((row) => ({
            ...row,
            Cluster: row.Cluster ?? "",
            TotalPelanggan: Number(row.TotalPelanggan ?? 0),
        }));
    }

    if (type === "sparepart") {
        return rows.map((row) => ({
            ...row,
            Cluster: row.Cluster ?? "",
            Peringkat: Number(row.Peringkat ?? 0),
            FrekuensiTransaksi: Number(row.FrekuensiTransaksi ?? 0),
            TotalQty: Number(row.TotalQty ?? 0),
            TotalPenjualan: Number(row.TotalPenjualan ?? 0),
        }));
    }

    return rows;
}

function buildBackupResult(rows, type) {
    const convertedRows = convertBackupRows(rows, type);

    const result = {
        source: "fallback-csv",
    };

    if (type === "customer") {
        const distribution = {};

        convertedRows.forEach((item) => {
            const segment = item.Segment;

            if (segment) {
                distribution[segment] = (distribution[segment] || 0) + 1;
            }
        });

        result.data = convertedRows;
        result.total_pelanggan = convertedRows.length;
        result.distribusi_segmentasi = distribution;
    }

    if (type === "profile") {
        result.profil = convertedRows;
    }

    if (type === "sparepart") {
        result.pola_sparepart = convertedRows;
    }

    return result;
}

function parseJSONBackup(json) {
    // Format JSON berupa array langsung.
    if (Array.isArray(json)) {
        const type = detectBackupType(json);
        return buildBackupResult(json, type);
    }

    if (!json || typeof json !== "object") {
        throw new Error("Struktur file JSON tidak valid.");
    }

    // Format JSON yang sudah memiliki struktur hasil segmentasi.
    const result = {};
    let found = false;

    if (Array.isArray(json.data) && json.data.length > 0) {
        result.data = convertBackupRows(json.data, "customer");
        result.total_pelanggan = json.total_pelanggan ?? result.data.length;

        result.distribusi_segmentasi = json.distribusi_segmentasi || {};

        found = true;
    }

    if (Array.isArray(json.profil) && json.profil.length > 0) {
        result.profil = json.profil;
        found = true;
    }

    if (Array.isArray(json.pola_sparepart) && json.pola_sparepart.length > 0) {
        result.pola_sparepart = json.pola_sparepart;
        found = true;
    }

    // Mendukung JSON yang menyimpan satu jenis data dalam properti lain.
    if (!found && Array.isArray(json.profil_cluster)) {
        result.profil = json.profil_cluster;
        found = true;
    }

    if (!found && Array.isArray(json.pola_sparepart)) {
        result.pola_sparepart = json.pola_sparepart;
        found = true;
    }

    if (!found && Array.isArray(json.rows)) {
        const type = detectBackupType(json.rows);
        return buildBackupResult(json.rows, type);
    }

    if (!found) {
        throw new Error(
            "Struktur JSON tidak dikenali. JSON harus berisi data, profil, atau pola_sparepart.",
        );
    }

    result.source = "fallback-csv";

    return result;
}

function UploadPanel({ onUploadSuccess }) {
    const fileInputRef = useRef(null);
    const fallbackInputRef = useRef(null);

    const [selectedFile, setSelectedFile] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [showGuide, setShowGuide] = useState(false);
    const [progressText, setProgressText] = useState(
        "Mengunggah dan memproses database...",
    );
    const [errorMessage, setErrorMessage] = useState("");
    const [successMessage, setSuccessMessage] = useState("");

    // Memilih dan memvalidasi file .mdb
    function handleFileSelection(file) {
        setErrorMessage("");
        setSuccessMessage("");

        if (!file) return;

        if (!file.name.toLowerCase().endsWith(".mdb")) {
            setSelectedFile(null);

            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }

            setErrorMessage("Format file harus Microsoft Access (.mdb).");
            return;
        }

        if (file.size === 0) {
            setSelectedFile(null);

            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }

            setErrorMessage(
                "File database kosong (0 byte). Pilih file .mdb yang valid.",
            );
            return;
        }

        setSelectedFile(file);
    }

    function handleChooseFile() {
        fileInputRef.current?.click();
    }

    function handleFileChange(event) {
        const file = event.target.files?.[0];
        handleFileSelection(file);
    }

    function handleDragOver(event) {
        event.preventDefault();
        setIsDragging(true);
    }

    function handleDragLeave(event) {
        event.preventDefault();
        setIsDragging(false);
    }

    function handleDrop(event) {
        event.preventDefault();
        setIsDragging(false);

        const file = event.dataTransfer.files?.[0];
        handleFileSelection(file);
    }

    // Mengirim database ke backend
    async function handleUpload() {
        if (!selectedFile) {
            setErrorMessage("Pilih file MDB terlebih dahulu.");
            return;
        }

        setIsUploading(true);
        setErrorMessage("");
        setSuccessMessage("");
        setProgressText("Mengunggah dan memproses database...");

        try {
            const result = await uploadDatabase(selectedFile);

            setProgressText("Menampilkan hasil segmentasi...");

            if (!result || typeof result !== "object") {
                throw new Error(
                    "Backend mengembalikan respons yang tidak valid.",
                );
            }

            if (!Array.isArray(result.data)) {
                throw new Error(
                    "Format hasil segmentasi dari backend tidak sesuai.",
                );
            }

            setSuccessMessage(
                result.message || "Segmentasi berhasil dilakukan.",
            );
            setProgressText("Proses selesai.");
            onUploadSuccess(result);
        } catch (error) {
            console.error("SEGMENTASI ERROR:", error);
            setErrorMessage(
                error.message || "Terjadi kesalahan saat memproses data.",
            );
        } finally {
            setIsUploading(false);
        }
    }

    // Mode cadangan: muat file JSON atau CSV hasil segmentasi sebelumnya
    async function handleFallbackChange(event) {
        const file = event.target.files?.[0];
        event.target.value = "";

        if (!file) return;

        setErrorMessage("");
        setSuccessMessage("");

        const lowerName = file.name.toLowerCase();

        if (!lowerName.endsWith(".json") && !lowerName.endsWith(".csv")) {
            setErrorMessage("File cadangan harus berformat .json atau .csv.");
            return;
        }

        if (file.size === 0) {
            setErrorMessage("File cadangan kosong (0 byte).");
            return;
        }

        try {
            const text = await file.text();
            let parsed;

            if (lowerName.endsWith(".json")) {
                const json = JSON.parse(text);
                parsed = parseJSONBackup(json);
            } else {
                const rows = parseCSV(text);
                const type = detectBackupType(rows);

                parsed = buildBackupResult(rows, type);
            }

            const loadedType = parsed.data
                ? "Data pelanggan"
                : parsed.profil
                  ? "Profil cluster"
                  : "Pola pembelian sparepart";

            setSuccessMessage(
                `${loadedType} berhasil dimuat dari ${file.name}.`,
            );

            onUploadSuccess(parsed, { merge: true });
        } catch (error) {
            setErrorMessage(error.message || "Gagal membaca file cadangan.");
        }
    }

    return (
        <section className="panel">
            <div className="section-heading">
                <div>
                    <h3>Upload Database</h3>

                    <p>
                        Unggah database Microsoft Access (.mdb) dari Bengkel2.0
                        untuk memulai proses segmentasi pelanggan.
                    </p>
                </div>

                <button
                    type="button"
                    className="button button-secondary button-sm"
                    onClick={() => setShowGuide((prev) => !prev)}
                >
                    {showGuide ? "Tutup Panduan" : "Panduan Singkat"}
                </button>
            </div>

            {showGuide && (
                <div className="guide-box">
                    <h4>Alur Penggunaan Admin</h4>
                    <ol>
                        <li>
                            Ekspor atau salin file database transaksi berformat{" "}
                            <strong>.mdb</strong> dari aplikasi Bengkel2.0.
                        </li>
                        <li>
                            Unggah file tersebut di area di bawah, lalu klik{" "}
                            <strong>Mulai Segmentasi</strong>.
                        </li>
                        <li>
                            Tinjau karakteristik tiap segmen dan rekomendasi
                            promosi yang tampil pada dashboard hasil.
                        </li>
                        <li>
                            Pilih segmen sasaran, salin template pesan atau
                            unduh daftar pelanggan (CSV) untuk dikirim manual
                            melalui WhatsApp.
                        </li>
                    </ol>
                </div>
            )}

            <div
                className={`upload-area ${isDragging ? "drag-active" : ""}`}
                id="dropArea"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
                <div className="upload-icon">
                    <span>↑</span>
                </div>

                <h3>Pilih Database Bengkel</h3>

                <p>Seret file ke area ini atau pilih file dari komputer.</p>

                <input
                    type="file"
                    id="fileInput"
                    accept=".mdb"
                    hidden
                    ref={fileInputRef}
                    onChange={handleFileChange}
                />

                <button
                    type="button"
                    className="button button-secondary"
                    id="chooseButton"
                    onClick={handleChooseFile}
                    disabled={isUploading}
                >
                    Pilih File MDB
                </button>

                <div id="fileName" className="file-name">
                    {selectedFile
                        ? `File dipilih: ${selectedFile.name}`
                        : "Belum ada file dipilih"}
                </div>
            </div>

            <div className="upload-footer">
                <div className="upload-note">
                    Format utama: Microsoft Access (.mdb)
                </div>

                <div className="upload-actions">
                    <input
                        type="file"
                        accept=".json,.csv"
                        hidden
                        ref={fallbackInputRef}
                        onChange={handleFallbackChange}
                    />

                    <button
                        type="button"
                        className="button button-secondary button-sm"
                        disabled={isUploading}
                        onClick={() => fallbackInputRef.current?.click()}
                        title="Rencana cadangan: muat hasil segmentasi dari file CSV atau JSON"
                    >
                        Muat Cadangan (CSV/JSON)
                    </button>

                    <button
                        type="button"
                        className="button button-primary"
                        id="uploadButton"
                        disabled={!selectedFile || isUploading}
                        onClick={handleUpload}
                    >
                        {isUploading ? "Memproses..." : "Mulai Segmentasi"}
                    </button>
                </div>
            </div>

            {isUploading && (
                <div id="progressArea" className="progress-area">
                    <div className="progress-track">
                        <div className="progress-bar"></div>
                    </div>

                    <p id="progressText">{progressText}</p>
                </div>
            )}

            {errorMessage && (
                <div className="message error" role="alert">
                    {errorMessage}
                </div>
            )}

            {successMessage && (
                <div className="message success" role="status">
                    {successMessage}
                </div>
            )}
        </section>
    );
}

export default UploadPanel;
