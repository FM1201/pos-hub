// File: server.js
// Lokasi: di dalam folder utama (ipr-pos-fullstack)

const express = require('express');
const path = require('path');
const { google } = require('googleapis');
const { GoogleAuth } = require('google-auth-library');
const mysql = require('mysql2/promise');

const app = express();
const port = 3001;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'client/build')));

// --- Konfigurasi Database MySQL ---
const dbConfig = {
    host: 'auth-db1981.hstgr.io', // <<< PASTIKAN INI SUDAH BENAR
    user: 'u904878854_ipr',
    password: 'Fajarr12!',
    database: 'u904878854_ipr',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};
let pool;

// --- Konfigurasi Google Sheets ---
const SPREADSHEET_ID = '1uuwhNafaUFM2QSVoc3e9TbgJVq2O7g3OjmchPjg2yxw'; 
const KEYFILEPATH = path.join(__dirname, 'credentials.json');
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const auth = new GoogleAuth({ keyFile: KEYFILEPATH, scopes: SCOPES });
let sheets;

// === API ENDPOINTS ===

// [GET] Mengambil semua produk dari MySQL
app.get('/api/products', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM products ORDER BY id DESC');
        res.json(rows);
    } catch (error) {
        console.error("Error mengambil produk dari MySQL:", error);
        res.status(500).json({ message: 'Gagal mengambil data produk' });
    }
});

// [POST] Menambahkan produk baru ke MySQL
app.post('/api/products', async (req, res) => {
    const { name, size, price, stock } = req.body;
    try {
        const sql = 'INSERT INTO products (name, size, price, stock) VALUES (?, ?, ?, ?)';
        const [result] = await pool.query(sql, [name, size, price, stock]);
        res.status(201).json({ id: result.insertId, ...req.body });
    } catch (error) {
        console.error("Error menambah produk ke MySQL:", error);
        res.status(500).json({ message: 'Gagal menyimpan produk baru' });
    }
});

// [PUT] Mengedit produk yang ada di MySQL
app.put('/api/products/:id', async (req, res) => {
    const { id } = req.params;
    const { name, size, price, stock } = req.body;
    try {
        const sql = 'UPDATE products SET name = ?, size = ?, price = ?, stock = ? WHERE id = ?';
        const [result] = await pool.query(sql, [name, size, price, stock, id]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Produk tidak ditemukan' });
        }
        res.status(200).json({ id: parseInt(id), ...req.body });
    } catch (error) {
        console.error(`Error mengedit produk ID ${id}:`, error);
        res.status(500).json({ message: 'Gagal mengedit produk' });
    }
});


// [POST] Membuat transaksi baru (Update MySQL, Catat di Google Sheets)
app.post('/api/transactions', async (req, res) => {
    const { customerName, total, items } = req.body;
    const connection = await pool.getConnection();

    try {
        await connection.beginTransaction();
        for (const item of items) {
            const updateStockSql = 'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?';
            const [updateResult] = await connection.query(updateStockSql, [item.qty, item.id, item.qty]);
            if (updateResult.affectedRows === 0) {
                throw new Error(`Stok untuk produk ${item.name} tidak mencukupi.`);
            }
        }
        await connection.commit();

        try {
            const trxResponse = await sheets.spreadsheets.values.get({
                spreadsheetId: SPREADSHEET_ID,
                range: 'Transactions!A:A',
            });
            const newTrxId = `TRX-${(trxResponse.data.values?.length || 0)}`;
            const newTrxRow = [[newTrxId, new Date().toISOString(), customerName, JSON.stringify(items), total]];
            
            await sheets.spreadsheets.values.append({
                spreadsheetId: SPREADSHEET_ID,
                range: 'Transactions!A:E',
                valueInputOption: 'USER_ENTERED',
                resource: { values: newTrxRow },
            });
        } catch (sheetsError) {
            console.error("Peringatan: Transaksi berhasil di MySQL tetapi gagal dicatat di Google Sheets.", sheetsError);
        }

        res.status(201).json({ message: 'Transaksi berhasil' });

    } catch (error) {
        await connection.rollback();
        console.error("Error saat checkout:", error);
        res.status(500).json({ message: error.message || 'Gagal memproses transaksi' });
    } finally {
        connection.release();
    }
});

// Catch-all route untuk menyajikan aplikasi React
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'client/build', 'index.html'));
});

// Fungsi utama untuk memulai server
async function startServer() {
    try {
        // Inisialisasi dan tes koneksi MySQL Pool
        pool = mysql.createPool(dbConfig);
        const connection = await pool.getConnection();
        console.log("Berhasil terhubung ke database MySQL.");
        connection.release();

        // Inisialisasi koneksi Google Sheets API
        const client = await auth.getClient();
        sheets = google.sheets({ version: 'v4', auth: client });
        console.log("Berhasil terhubung ke Google Sheets API.");
        
        app.listen(port, () => {
            console.log(`Server berjalan di http://localhost:${port}`);
        });
    } catch (error) {
        console.error("Gagal memulai server:", error.message);
        console.error("Pastikan konfigurasi database (host, user, password) sudah benar dan database dapat diakses.");
    }
}

startServer();
