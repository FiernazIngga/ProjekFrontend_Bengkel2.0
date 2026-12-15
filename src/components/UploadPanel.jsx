import { useRef, useState } from "react";
import { uploadDatabase } from "../services/api";

function UploadPanel({ onUploadSuccess }) {
    const fileInputRef = useRef(null);

    const [selectedFile, setSelectedFile] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [progressText, setProgressText] = useState(
        "Mengunggah dan memproses database...",
    );
    const [errorMessage, setErrorMessage] = useState("");
    const [successMessage, setSuccessMessage] = useState("");

    // Memilih dan memvalidasi file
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

        setSelectedFile(file);
    }

    // Membuka dialog pemilihan file
    function handleChooseFile() {
        fileInputRef.current?.click();
    }

    // Menangani perubahan input file
    function handleFileChange(event) {
        const file = event.target.files?.[0];

        handleFileSelection(file);
    }

    // Drag and drop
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

    return (
    <div className="container">
        <section className="panel">
            <div className="section-heading">
                <div>
                    <h3>Upload Database</h3>

                    <p>
                        Unggah database Microsoft Access untuk memulai proses
                        segmentasi pelanggan.
                    </p>
                </div>
            </div>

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
                    Format yang didukung: Microsoft Access (.mdb)
                </div>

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

            {isUploading && (
                <div id="progressArea" className="progress-area">
                    <div className="progress-track">
                        <div className="progress-bar"></div>
                    </div>

                    <p id="progressText">{progressText}</p>
                </div>
            )}

            {errorMessage && (
                <div className="message error">{errorMessage}</div>
            )}

            {successMessage && (
                <div className="message success">{successMessage}</div>
            )}
        </section>
    </div>
    );
}

export default UploadPanel;
