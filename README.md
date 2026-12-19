# RailTalk

RailTalk adalah prototipe layanan mandiri berbasis suara untuk penumpang di hub Dukuh Atas dan BNI City. Pengguna dapat bertanya tentang rute KRL, MRT, dan LRT atau mencoba pemesanan tiket KA Bandara. Kiosk berjalan di browser desktop. Jadwal, tarif, QR, pembayaran, cetak, dan pengiriman tiket pada alur demo bersifat simulasi.

## Menjalankan RailTalk di Windows

Frontend Vite dan backend Python berjalan di dua jendela **Command Prompt (CMD)** pada laptop yang sama. Backend memakai Whisper untuk mengenali ucapan dari mikrofon dan Piper untuk membacakan jawaban.

Siapkan **Git**, **Python 3.10**, **Node.js 20.19+ pada seri 20 atau Node.js 22.12+**, dan browser desktop yang bisa mengakses mikrofon, seperti Chrome. Siapkan koneksi internet untuk instalasi dan unduhan model pertama.

### 1. Unduh proyek

Buka CMD di folder tempat kamu ingin menyimpan proyek, lalu jalankan perintah berikut.

```cmd
git clone https://github.com/Vinn673/RailTalk.git
cd RailTalk
```

Kalau repo sudah ada di laptopmu, buka folder yang sama dan jalankan `git switch main` lalu `git pull --ff-only origin main` untuk mengambil versi terbaru.

Jalankan perintah berikutnya dari folder proyek yang berisi `package.json`, `asr/`, dan `logic/`. Untuk membuka CMD langsung di folder itu, buka foldernya di File Explorer, ketik `cmd` di bilah alamat, lalu tekan Enter.

### 2. Pasang dependensi frontend

```cmd
node --version
npm ci
```

### 3. Pasang dependensi backend dan unduh model suara Piper

Buat virtual environment Python dan pasang dependensi ASR serta logika layanan.

```cmd
py -3.10 -m venv asr\.venv
asr\.venv\Scripts\python.exe -m pip install -r asr/requirements.txt -r logic/requirements.txt
```

Jika perintah `py` tidak tersedia, cek `python --version`. Jika hasilnya Python 3.10, gunakan `python -m venv asr\.venv` untuk membuat virtual environment.

Unduh model suara Indonesia dari folder proyek.

```cmd
asr\.venv\Scripts\python.exe -m piper.download_voices id_ID-news_tts-medium --download-dir asr/voices
```

Pastikan file `id_ID-news_tts-medium.onnx` dan `id_ID-news_tts-medium.onnx.json` tersedia di `asr/voices/`. Whisper mengunduh model `small` secara otomatis pada langkah 5 saat backend pertama kali dijalankan.

### 4. Atur koneksi frontend ke backend

Dari folder yang berisi `package.json`, jalankan `notepad .env.local`. Pilih **Yes** jika Notepad meminta izin membuat file. Tempel dua baris ini dan simpan.

```env
VITE_ASR_WS_URL=ws://127.0.0.1:8000/ws/asr
VITE_TTS_URL=http://127.0.0.1:8000/tts
```

Kalau muncul dialog **Save As**, pilih **All files** dan gunakan nama persis `.env.local`. Alamat WebSocket digunakan untuk transkripsi, sedangkan alamat HTTP digunakan untuk jawaban suara. Keduanya menunjuk ke backend pada port `8000` di laptop yang sama. Setiap laptop perlu file `.env.local` sendiri. Jika Vite sudah berjalan saat file ini diubah, hentikan Vite dengan `Ctrl+C`, lalu jalankan kembali.

### 5. Jalankan backend di CMD pertama

```cmd
asr\.venv\Scripts\python.exe -m asr.server --voice asr\voices\id_ID-news_tts-medium.onnx
```

Saat pertama dijalankan, server akan mengunduh model Whisper sekitar **486 MB**. Tunggu sampai muncul **Model siap** dan **Uvicorn running on http://127.0.0.1:8000**. Biarkan CMD ini tetap terbuka.

Buka [status backend](http://127.0.0.1:8000/health). Nilai `"status": "ok"` dan `"mock": false` menunjukkan backend siap untuk transkripsi live. Piper memuat model suara saat permintaan jawaban suara pertama diterima.

### 6. Jalankan frontend di CMD kedua

Buka jendela CMD kedua di folder proyek yang sama. Biarkan CMD backend tetap berjalan.

```cmd
npm run dev
```

Buka alamat **Local** yang ditampilkan Vite, biasanya [http://localhost:5173/](http://localhost:5173/). Jika Vite menggunakan port lain karena `5173` sedang dipakai, buka alamat yang dicetak di terminal.

### 7. Coba dari suara sampai jawaban

1. Klik **Mulai panggilan**, lalu izinkan akses mikrofon saat browser memintanya.
2. Ucapkan *“Dari Dukuh Atas mau ke Bogor, transit di mana dan tarifnya berapa?”* Kamu bisa melihat teks sementara di kotak **Transkrip parsial** saat hasilnya tersedia.
3. Klik **Selesai bicara**. Tunggu sampai layar **Sudah benar?** menampilkan **Transkrip suara**.
4. Periksa ucapan yang tertangkap. Jika ada kata yang keliru, gunakan **Edit teks** atau **Ucapkan ulang**. Lalu klik **Konfirmasi & lanjut**.
5. Periksa kartu rute dan dengarkan balasan Piper. Jika browser meminta klik untuk memutar audio, gunakan **Dengarkan jawaban**.

Untuk mencoba tiket, ucapkan *“Pesan dua tiket kereta bandara dari BNI City ke Soekarno Hatta jam setengah lima sore.”* Jika pemesanan dikenali, kartu tiket, QR simulasi, dan tombol **Saya sudah bayar** akan tampil. Pembayaran, pencetakan, dan pengiriman tiket di RailTalk bersifat simulasi.

Saat akan membuka kembali proyek di laptop yang sudah disiapkan, ulangi **langkah 5 dan 6**. Hentikan masing-masing proses dengan `Ctrl+C` di CMD terkait setelah selesai.

## Opsi pengujian saat backend berjalan

| Parameter URL | Fungsi |
| --- | --- |
| `?debug=1` | Membuka **Status sistem**. Metrik yang belum tersedia tampil sebagai `-`. |
| `?pay=fail` | Memulai demo dengan verifikasi pembayaran gagal. Ubah lewat panel untuk mencoba lagi. |
| `?idle=off` | Mematikan reset setelah 60 detik tanpa interaksi. Hitung mundur terima kasih tetap berjalan. |
| `?mode=uji` | Mengakhiri alur tiket di konfirmasi pesanan, sebelum pembayaran, cetak, atau kirim. |

## Jika ada kendala

| Gejala | Yang perlu dicek |
| --- | --- |
| Terminal masih di **Memuat faster-whisper small int8** | Tunggu unduhan pertama selesai. Peringatan Hugging Face soal symlink Windows atau login bisa muncul saat unduhan berjalan. Jika unduhan tampak tertahan, hentikan backend dengan `Ctrl+C`, jalankan `set HF_HUB_DISABLE_XET=1` di CMD yang sama, lalu jalankan ulang perintah backend. [Pengaturan Hugging Face](https://huggingface.co/docs/huggingface_hub/en/package_reference/environment_variables#hfhubdisablexet) |
| Status backend menampilkan `"mock": true` | Hentikan proses backend di CMD dengan `Ctrl+C`, lalu jalankan perintah persis seperti di langkah 5. |
| WebSocket gagal tersambung atau ucapan tidak ditranskrip | Pastikan [status backend](http://127.0.0.1:8000/health) bisa dibuka. Cek nama file `.env.local` dan nilai `VITE_ASR_WS_URL`, lalu restart Vite. |
| Mikrofon tidak terbaca | Izinkan mikrofon pada pengaturan situs, pilih input yang benar, lalu mulai ulang panggilan. |
| Jawaban teks muncul tapi suara belum keluar | Cek `VITE_TTS_URL`, pastikan perintah backend menyertakan `--voice` yang benar, lalu lihat status di kotak jawaban. Gunakan **Dengarkan jawaban** jika autoplay diblokir. |

## Build dan lokasi kode

```cmd
npm run build
```

| Lokasi | Isi |
| --- | --- |
| [index.html](index.html), [src/kiosk/](src/kiosk/) | UI kiosk, transkrip, konfirmasi, kartu hasil, dan checkout simulasi. |
| [src/services/](src/services/) | Klien WebSocket dan TTS yang menghubungkan antarmuka ke backend. |
| [asr/server.py](asr/server.py) | Backend FastAPI yang melayani `/health`, `/ws/asr`, dan `/tts`. |
| [logic/](logic/) | Pengenalan maksud, detail permintaan, dan pencarian jawaban rute atau tiket. |
| [recorder.html](recorder.html) | Perekam cadangan melalui Vite dev server. |
| [PRODUCT.md](PRODUCT.md) | Konteks produk dan pembagian lingkup tim. |

## Alur integrasi

Frontend mengirim audio PCM signed 16-bit little-endian, mono, 16 kHz ke `/ws/asr`. Setelah **Selesai bicara**, kiosk menunggu transkrip final dan pesan `stopped`. Saat pengguna mengonfirmasi, frontend mengirim `{"type":"query","query_id":1,"text":"..."}`. Server menjalankan logika rute atau tiket dan mengembalikan ID yang sama sehingga UI memilih jawaban untuk pertanyaan yang dikonfirmasi. Frontend memanggil `POST /tts` dengan teks jawaban dan memutar audio WAV yang dikembalikan Piper.
