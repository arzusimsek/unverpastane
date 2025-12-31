const express = require('express');
const session = require('express-session');
const path = require('path');
const multer = require('multer');
const db = require('./config/db');
const net = require('net');

const app = express();

// Akıllı port yönetimi sistemi
async function findAvailablePort(startPort = 5000, maxAttempts = 10) {
    for (let i = 0; i < maxAttempts; i++) {
        const port = startPort + i;
        const isAvailable = await checkPortAvailability(port);
        if (isAvailable) {
            return port;
        }
    }
    throw new Error(`${startPort} ile ${startPort + maxAttempts - 1} arasında uygun port bulunamadı`);
}

// Port kullanılabilirlik kontrolü
function checkPortAvailability(port) {
    return new Promise((resolve) => {
        const server = net.createServer();
        let resolved = false;

        // Timeout ekle - 2 saniye içinde cevap vermezse false döndür
        const timeout = setTimeout(() => {
            if (!resolved) {
                resolved = true;
                server.close(() => { });
                resolve(false);
            }
        }, 2000);

        server.listen(port, () => {
            // Port kullanılabilir, server'ı kapat ve true döndür
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                server.close(() => {
                    resolve(true);
                });
            }
        });

        server.on('error', (err) => {
            // Port kullanımda veya hata var
            if (!resolved) {
                resolved = true;
                clearTimeout(timeout);
                resolve(false);
            }
        });
    });
}

// Port belirleme
let PORT = process.env.PORT;

// Multer yapılandırması - dekont yükleme için
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const uploadDir = path.join(__dirname, 'uploads', 'dekontlar');
        const fs = require('fs');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, 'dekont-' + uniqueSuffix + ext);
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: function (req, file, cb) {
        const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'application/pdf'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Sadece PNG, JPG veya PDF dosyaları yüklenebilir'), false);
        }
    }
});

// Middleware - Express 4.16+ built-in body parser
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session yapılandırması
app.use(session({
    secret: 'keskinfirin-secret-key-2024',
    resave: true, // Her istekte session'ı kaydet (güvenlik için)
    saveUninitialized: false,
    name: 'connect.sid', // Cookie adı
    cookie: {
        secure: false, // HTTPS için true yapın
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000, // 24 saat
        sameSite: 'lax', // Cookie'lerin gönderilmesi için
        path: '/' // Tüm path'lerde geçerli
    }
}));

// Static dosyalar - önce root klasörü (mevcut HTML/CSS/JS), sonra public klasörü
app.use(express.static(path.join(__dirname))); // Mevcut HTML, CSS, JS dosyaları için
app.use('/public', express.static(path.join(__dirname, 'public'))); // Public klasörü varsa
app.use('/uploads', express.static(path.join(__dirname, 'uploads'))); // Upload edilen dosyalar için

// Veritabanı tablolarını başlat
db.initializeTables().then(() => {
    console.log('\n🚀 Backend hazır! Tablolar tespit edildi.\n');
}).catch(err => {
    console.error('❌ Tablo tespiti sırasında hata:', err);
});

// Routes
const authRoutes = require('./routes/authRoutes');
app.use('/api/auth', authRoutes);

const productRoutes = require('./routes/productRoutes');
app.use('/api/products', productRoutes);

const materialRoutes = require('./routes/materialRoutes');
app.use('/api/materials', materialRoutes);

// Stok uyarıları endpoint'i
app.get('/api/stok-uyarilari', async (req, res) => {
    try {
        // Rezerve miktarlarıyla birlikte malzemeleri çek
        const [materials] = await db.pool.execute(`
            SELECT 
                m.malzeme_id,
                m.ad as malzeme_adi,
                m.stok_miktari,
                COALESCE(SUM(sr.rezerve_miktar), 0) as rezerve_miktar
            FROM malzemeler m
            LEFT JOIN stok_rezervasyonlari sr ON m.malzeme_id = sr.malzeme_id AND sr.durum = 'aktif'
            GROUP BY m.malzeme_id, m.ad, m.stok_miktari
            HAVING COALESCE(SUM(sr.rezerve_miktar), 0) > 0 OR m.stok_miktari <= 10
            ORDER BY (m.stok_miktari - COALESCE(SUM(sr.rezerve_miktar), 0)) ASC
        `);

        const uyarilar = materials.map(material => ({
            malzeme_id: material.malzeme_id,
            malzeme_adi: material.malzeme_adi,
            mevcut_stok: material.stok_miktari,
            rezerve_miktar: material.rezerve_miktar,
            kullanilabilir_stok: material.stok_miktari - material.rezerve_miktar,
            minimum_stok: 10, // Sabit değer
            durum: (material.stok_miktari - material.rezerve_miktar) <= 0 ? 'kritik' : 'uyari'
        }));

        res.json({ success: true, uyarilar: uyarilar });
    } catch (error) {
        console.error('❌ Stok uyarıları hatası:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

const orderRoutes = require('./routes/orderRoutes');
app.use('/api/orders', orderRoutes);


const reportRoutes = require('./routes/reportRoutes');
app.use('/api/reports', reportRoutes);

// Maliyetler endpoint'i
app.get('/api/reports/costs', async (req, res) => {
    try {


        // urun_varyasyonlari tablosundan başlayarak ürünleri al
        const [costs] = await db.pool.execute(`
            SELECT DISTINCT
                u.urun_id,
                u.ad as urun_adi,
                u.kategori,
                uv.urunvaryasyon_id as varyasyon_id,
                b.tanim as boyut_adi,
                uv.fiyat as satis_fiyati
            FROM urun_varyasyonlari uv
            INNER JOIN urunler u ON uv.urun_id = u.urun_id
            LEFT JOIN boyutlar b ON uv.boyut_id = b.boyut_id
            INNER JOIN receteler r ON uv.urunvaryasyon_id = r.varyasyon_id
            ORDER BY u.ad, b.tanim
        `);

        // Her ürün varyasyonu için detaylı malzeme listesi ve maliyet hesaplama
        const costsWithDetails = [];
        for (const cost of costs) {
            console.log(`📊 Varyasyon ${cost.varyasyon_id} (${cost.urun_adi} - ${cost.boyut_adi}) için maliyet hesaplanıyor...`);

            // receteler tablosundan varyasyon_id'ye göre malzemeleri çek
            const [materials] = await db.pool.execute(`
                SELECT 
                    m.malzeme_id,
                    m.ad as malzeme_adi,
                    r.miktar,
                    COALESCE(m.maliyet, 0) as birim_fiyat,
                    (r.miktar * COALESCE(m.maliyet, 0)) as toplam_maliyet
                FROM receteler r
                INNER JOIN malzemeler m ON r.malzeme_id = m.malzeme_id
                WHERE r.varyasyon_id = ?
                ORDER BY m.ad
            `, [cost.varyasyon_id]);

            console.log(`   - ${materials.length} malzeme bulundu`);

            // Toplam maliyeti hesapla
            const toplamMaliyet = materials.reduce((sum, material) => {
                return sum + (material.miktar * material.birim_fiyat);
            }, 0);

            console.log(`   - Toplam maliyet: ${toplamMaliyet.toFixed(2)}₺`);

            costsWithDetails.push({
                ...cost,
                toplam_maliyet: toplamMaliyet,
                malzemeler: materials.map(material => ({
                    ad: material.malzeme_adi,
                    miktar: material.miktar,
                    birim_fiyat: material.birim_fiyat,
                    maliyet: material.miktar * material.birim_fiyat
                }))
            });
        }

        res.json({ success: true, costs: costsWithDetails });
    } catch (error) {
        console.error('❌ Maliyetler hatası:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Kafe satış analizi endpoint'i
app.get('/api/reports/cafe-analysis', async (req, res) => {
    try {
        const bugun = new Date().toISOString().split('T')[0];

        // Bugünkü satışları kafe_satislari tablosundan çek
        const [todaySales] = await db.pool.execute(`
            SELECT 
                ks.urun_id,
                u.ad as name,
                u.kategori as category,
                COALESCE(SUM(ks.miktar), 0) as sold_today,
                COALESCE(SUM(ks.toplam_tutar), 0) as revenue_today
            FROM kafe_satislari ks
            JOIN urunler u ON ks.urun_id = u.urun_id
            WHERE DATE(ks.satis_tarihi) = ?
            AND u.kategori IN ('Klasik Pastalar', 'Poğaçalar', 'Kurabiyeler', 'Ekler', 'Şerbetli Tatlılar', 'İçecekler')
            GROUP BY ks.urun_id, u.ad, u.kategori
            ORDER BY u.kategori, u.ad
        `, [bugun]);

        // Bugünkü stok durumunu kafe_gunluk_stok tablosundan çek
        const [todayStock] = await db.pool.execute(`
            SELECT 
                urun_id,
                stok_miktari as current_stock,
                baslangic_stok as initial_stock
            FROM kafe_gunluk_stok 
            WHERE DATE(tarih) = ?
        `, [bugun]);

        // Stok verilerini ürün ID'ye göre map'e çevir
        const stockMap = {};
        todayStock.forEach(stock => {
            stockMap[stock.urun_id] = {
                current_stock: stock.current_stock || 0,
                initial_stock: stock.initial_stock || 0
            };
        });

        // Son 7 günün satış verilerini al (trend analizi için)
        const [weekSales] = await db.pool.execute(`
            SELECT 
                ks.urun_id,
                COALESCE(SUM(ks.miktar), 0) as total_sold_week,
                COALESCE(AVG(ks.miktar), 0) as avg_daily_sales
            FROM kafe_satislari ks
            JOIN urunler u ON ks.urun_id = u.urun_id
            WHERE ks.satis_tarihi >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
            AND u.kategori IN ('Klasik Pastalar', 'Poğaçalar', 'Kurabiyeler', 'Ekler', 'Şerbetli Tatlılar', 'İçecekler')
            GROUP BY ks.urun_id
        `);

        // Haftalık satış verilerini map'e çevir
        const weekSalesMap = {};
        weekSales.forEach(sale => {
            weekSalesMap[sale.urun_id] = {
                total_sold_week: sale.total_sold_week || 0,
                avg_daily_sales: sale.avg_daily_sales || 0
            };
        });

        // Kategorilere göre grupla ve analiz et
        const groupedData = {};
        todaySales.forEach(product => {
            const category = product.category?.toLowerCase().replace(/[^a-z]/g, '') || 'diger';
            if (!groupedData[category]) {
                groupedData[category] = [];
            }

            // Stok bilgilerini al
            const stockInfo = stockMap[product.urun_id] || { current_stock: 0, initial_stock: 0 };
            const weekInfo = weekSalesMap[product.urun_id] || { total_sold_week: 0, avg_daily_sales: 0 };

            // Başlangıç stok hesaplama
            let initialStock = stockInfo.initial_stock;
            let currentStock = stockInfo.current_stock;
            let soldToday = product.sold_today;

            // Eğer başlangıç stok yoksa, mevcut stok + bugün satılan = başlangıç stok
            if (initialStock === 0) {
                initialStock = currentStock + soldToday;

                // Eğer hala 0 ise kategori bazlı varsayılan değer kullan
                if (initialStock === 0) {
                    switch (category) {
                        case 'klasikpastalar':
                            initialStock = 10;
                            break;
                        case 'pogacalar':
                            initialStock = 30;
                            break;
                        case 'kurabiyeler':
                            initialStock = 40;
                            break;
                        case 'ekler':
                            initialStock = 20;
                            break;
                        case 'serbetlitatllar':
                            initialStock = 50;
                            break;
                        case 'icecekler':
                            initialStock = 100;
                            break;
                        default:
                            initialStock = 20;
                    }
                    currentStock = Math.max(0, initialStock - soldToday);
                }
            }

            // Ürün verisini kategoriye ekle
            groupedData[category].push({
                name: product.name,
                initialStock: initialStock,
                sold: soldToday,
                remaining: currentStock,
                revenue_today: product.revenue_today || 0,
                total_sold_week: weekInfo.total_sold_week,
                avg_daily_sales: weekInfo.avg_daily_sales,
                sales_ratio: initialStock > 0 ? (soldToday / initialStock) * 100 : 0,
                trend: weekInfo.avg_daily_sales > 0 ? (soldToday / weekInfo.avg_daily_sales) : 1
            });
        });

        res.json({
            success: true,
            cafeData: groupedData
        });

    } catch (error) {
        console.error('❌ Kafe analiz verisi hatası:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Online siparişler raporu endpoint'i
app.get('/api/reports/online-orders', async (req, res) => {
    try {
        // Bu ay için tarih aralığı
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);

        // Bu ayki siparişlerin toplam cirosu
        const [revenueStats] = await db.pool.execute(`
            SELECT 
                COALESCE(SUM(sd.birim_fiyat * sd.adet), 0) as totalRevenue
            FROM siparis_detay sd
            INNER JOIN siparisler s ON sd.siparis_id = s.siparis_id
            WHERE s.tarih >= ? AND s.tarih <= ?
        `, [startOfMonth, endOfMonth]);

        // Bu ayki siparişlerin toplam maliyeti (receteler ve malzemeler tablosundan)
        const [costStats] = await db.pool.execute(`
            SELECT 
                COALESCE(SUM(
                    (r.miktar * m.maliyet * sd.adet) / 1000
                ), 0) as totalCost
            FROM siparis_detay sd
            INNER JOIN siparisler s ON sd.siparis_id = s.siparis_id
            INNER JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.urunvaryasyon_id
            INNER JOIN receteler r ON uv.urunvaryasyon_id = r.varyasyon_id
            INNER JOIN malzemeler m ON r.malzeme_id = m.malzeme_id
            WHERE s.tarih >= ? AND s.tarih <= ?
        `, [startOfMonth, endOfMonth]);

        // Kategori bazlı satış verileri
        const [categorySales] = await db.pool.execute(`
            SELECT 
                u.kategori as category,
                COALESCE(SUM(sd.birim_fiyat * sd.adet), 0) as categoryRevenue,
                COALESCE(SUM(sd.adet), 0) as totalQuantity,
                COALESCE(COUNT(DISTINCT sd.siparis_id), 0) as orderCount
            FROM siparis_detay sd
            INNER JOIN siparisler s ON sd.siparis_id = s.siparis_id
            INNER JOIN urunler u ON sd.urun_id = u.urun_id
            WHERE s.tarih >= ? AND s.tarih <= ?
            GROUP BY u.kategori
            ORDER BY categoryRevenue DESC
        `, [startOfMonth, endOfMonth]);

        const totalRevenue = revenueStats[0]?.totalRevenue || 0;
        const totalCost = costStats[0]?.totalCost || 0;
        const totalProfit = totalRevenue - totalCost;

        res.json({
            success: true,
            totalCost: totalCost,
            totalRevenue: totalRevenue,
            totalProfit: totalProfit,
            categorySales: categorySales
        });

    } catch (error) {
        console.error('❌ Online siparişler raporu hatası:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});



const kafeRoutes = require('./routes/kafeRoutes');
app.use('/api/kafe', kafeRoutes);

const maliyetRoutes = require('./routes/maliyetRoutes');
app.use('/api/maliyet', maliyetRoutes);

// Admin route'ları
const orderController = require('./controllers/orderController');
app.get('/admin/siparisler/bekleyen', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        orderController.getPendingOrders(req, res);
    } else {
        res.status(401).json({ success: false, message: 'Yetkisiz erişim' });
    }
});

app.post('/admin/siparis/onayla/:id', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        orderController.approveOrder(req, res);
    } else {
        res.status(401).json({ success: false, message: 'Yetkisiz erişim' });
    }
});

app.post('/admin/siparis/reddet/:id', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        orderController.rejectOrder(req, res);
    } else {
        res.status(401).json({ success: false, message: 'Yetkisiz erişim' });
    }
});

app.post('/admin/siparis/hazir/:id', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        orderController.markOrderAsReady(req, res);
    } else {
        res.status(401).json({ success: false, message: 'Yetkisiz erişim' });
    }
});

app.post('/admin/siparis/teslim/:id', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        orderController.markOrderAsDelivered(req, res);
    } else {
        res.status(401).json({ success: false, message: 'Yetkisiz erişim' });
    }
});

// Sipariş oluşturma endpoint'i (FormData - ödeme yöntemi ile)
app.post('/siparis-olustur', upload.any(), async (req, res) => {
    try {
        console.log('📝 Sipariş oluşturma isteği alındı');
        console.log('   - Session ID:', req.sessionID);
        console.log('   - Session:', JSON.stringify(req.session, null, 2));
        console.log('   - Session musteriId:', req.session ? req.session.musteriId : 'Session yok');
        console.log('   - Session role:', req.session ? req.session.role : 'Session yok');
        console.log('   - Body:', req.body);
        console.log('   - Files:', req.files ? req.files.map(f => f.filename) : 'Yok');
        console.log('   - Headers cookie:', req.headers.cookie);

        const musteriId = req.session ? req.session.musteriId : null;

        if (!musteriId) {
            console.error('❌ musteriId bulunamadı!');
            console.error('   - Session var mı?', !!req.session);
            console.error('   - Session keys:', req.session ? Object.keys(req.session) : 'Session yok');
            return res.status(401).json({
                success: false,
                message: "Giriş yapılmamış. Lütfen tekrar giriş yapın."
            });
        }

        // Integer'a çevir
        let musteriIdInt = musteriId;
        if (typeof musteriId === 'string') {
            musteriIdInt = parseInt(musteriId, 10);
        }
        musteriIdInt = Math.floor(Number(musteriIdInt));

        // FormData'dan gelen veriler - FormData string olarak gelir
        const { urun_id, varyasyon_id, boyut, krema, meyve1, meyve2, aciklama, teslim_tarihi, toplam_tutar, ozel_yazi, items, odeme_yontemi, kart_numarasi, kart_sahibi, kart_son_kullanim, kart_cvv } = req.body;

        console.log('📦 FormData verileri:', {
            urun_id,
            varyasyon_id,
            boyut,
            krema,
            meyve1,
            meyve2,
            aciklama,
            teslim_tarihi,
            toplam_tutar,
            ozel_yazi,
            items: items ? 'items array var' : 'items yok',
            odeme_yontemi,
            kart_numarasi: kart_numarasi ? '***' + kart_numarasi.slice(-4) : 'yok',
            kart_sahibi: kart_sahibi || 'yok',
            kart_son_kullanim: kart_son_kullanim || 'yok'
        });

        // Items array'i parse et (eğer varsa)
        let itemsArray = [];
        if (items) {
            const fs = require('fs');
            try {
                fs.writeFileSync('debug_payload.json', JSON.stringify(items, null, 2));
                console.log('📝 Payload written to debug_payload.json');
            } catch (err) {
                console.error('Failed to write debug payload', err);
            }

            try {
                itemsArray = typeof items === 'string' ? JSON.parse(items) : items;
                console.log('📦 Items array parse edildi:', JSON.stringify(itemsArray, null, 2));
            } catch (e) {
                console.error('❌ Items parse hatası:', e.message);
                console.error('❌ Items string:', items);
            }
        }

        // Eğer items array varsa, onu kullan; yoksa tek ürün olarak işle
        let urunIdToUse = urun_id;
        if (itemsArray.length > 0) {
            // Items array'den ilk ürünün ID'sini al
            const firstItem = itemsArray[0];
            urunIdToUse = firstItem.urun_id || urun_id;
            console.log('📦 Items array\'den urun_id alındı:', urunIdToUse);
            console.log('📦 İlk item:', JSON.stringify(firstItem, null, 2));

            // Eğer hala urun_id yoksa, items array'deki diğer ürünleri kontrol et
            if (!urunIdToUse) {
                for (let i = 0; i < itemsArray.length; i++) {
                    if (itemsArray[i].urun_id) {
                        urunIdToUse = itemsArray[i].urun_id;
                        console.log(`📦 Item ${i}'den urun_id alındı:`, urunIdToUse);
                        break;
                    }
                }
            }
        }

        // Validasyon - Daha detaylı hata mesajı
        if (!urunIdToUse) {
            console.error('❌ urun_id bulunamadı!');
            console.error('   - req.body.urun_id:', urun_id);
            console.error('   - req.body.items:', items);
            console.error('   - itemsArray:', JSON.stringify(itemsArray, null, 2));
            console.error('   - req.body tam:', JSON.stringify(req.body, null, 2));
            return res.status(400).json({
                success: false,
                message: "Ürün ID'si gereklidir. Lütfen sepeti kontrol edin ve sayfayı yenileyin."
            });
        }

        if (!toplam_tutar) {
            return res.status(400).json({
                success: false,
                message: "Toplam tutar gereklidir"
            });
        }

        // Toplam tutarı parse et
        const toplamTutar = parseFloat(toplam_tutar) || 0;

        // Ürün ID'sini integer'a çevir
        const urunIdInt = parseInt(urunIdToUse, 10);
        if (isNaN(urunIdInt)) {
            console.error('❌ Geçersiz ürün ID:', urunIdToUse);
            return res.status(400).json({
                success: false,
                message: "Geçersiz ürün ID'si: " + urunIdToUse
            });
        }

        // Ürün bilgisini veritabanından al - HARDCODED table name
        let urunAdi = 'Ürün bilgisi yok';
        try {
            const [urunRows] = await db.pool.execute(
                `SELECT ad FROM urunler WHERE urun_id = ?`,
                [urunIdInt]
            );
            if (urunRows.length > 0) {
                urunAdi = urunRows[0].ad || 'Ürün bilgisi yok';
            } else {
                console.warn(`⚠️ Ürün ID ${urunIdInt} için veritabanında kayıt bulunamadı`);
            }
        } catch (e) {
            console.error('❌ Ürün bilgisi alınırken hata:', e.message);
            console.error('❌ Hata detayı:', e.stack);
        }

        console.log(`✅ Ürün bilgisi alındı: ${urunAdi} (ID: ${urunIdInt})`);

        // siparisler tablosunun kolonlarını kontrol et
        const siparisColumns = await db.getTableColumns('siparisler');
        const hasAciklama = siparisColumns.some(col => col.name.toLowerCase().includes('aciklama') || col.name.toLowerCase().includes('notlar'));
        const hasOzelYazi = siparisColumns.some(col => col.name.toLowerCase().includes('ozel') || col.name.toLowerCase().includes('yazi'));
        const hasDekont = siparisColumns.some(col => col.name.toLowerCase().includes('dekont'));
        const hasTeslimTarihi = siparisColumns.some(col => col.name.toLowerCase().includes('teslim') && col.name.toLowerCase().includes('tarih'));

        console.log('📋 Siparisler tablosu kolonları:', {
            hasAciklama,
            hasOzelYazi,
            hasDekont,
            hasTeslimTarihi,
            columns: siparisColumns.map(c => c.name)
        });

        // Dekont dosya yolu (opsiyonel - artık kullanılmıyor ama geriye dönük uyumluluk için)
        let dekontYolu = null;
        if (req.files && req.files.length > 0) {
            const dekontFile = req.files.find(f => f.fieldname === 'dekont');
            if (dekontFile) {
                dekontYolu = `/uploads/dekontlar/${dekontFile.filename}`;
            }
        }

        // Ödeme yöntemi ve kart bilgileri
        const odemeYontemi = req.body.odeme_yontemi || 'kredi_karti';
        const kartNumarasi = kart_numarasi || null;
        const kartSahibi = kart_sahibi || null;
        const kartSonKullanim = kart_son_kullanim || null;
        // CVV güvenlik nedeniyle loglanmamalı, sadece kaydedilmeli
        const kartCVV = kart_cvv || null;

        console.log('💳 Ödeme bilgileri:', {
            odeme_yontemi: odemeYontemi,
            kart_numarasi: kartNumarasi ? '***' + kartNumarasi.slice(-4) : 'yok',
            kart_sahibi: kartSahibi || 'yok',
            kart_son_kullanim: kartSonKullanim || 'yok',
            kart_cvv: kartCVV ? '***' : 'yok'
        });

        // Sipariş kaydı - dinamik kolon kontrolü ile
        let siparisQuery;
        let siparisParams;

        // Kolonları dinamik olarak oluştur
        const columns = ['musteri_id', 'toplam_tutar'];
        const values = [musteriIdInt, toplamTutar];

        if (hasTeslimTarihi) {
            columns.push('teslim_tarihi');
            values.push(teslim_tarihi || null);
        }

        columns.push('durum');
        values.push('Yeni Siparis'); // Sipariş oluşturulduğunda 'Yeni Siparis'

        if (hasAciklama) {
            columns.push('aciklama');
            values.push(aciklama || null);
        } else if (!hasAciklama) {
            // Eğer aciklama yoksa notlar kolonunu kullan
            const hasNotlar = siparisColumns.some(col => col.name.toLowerCase().includes('notlar'));
            if (hasNotlar) {
                columns.push('notlar');
                values.push(aciklama || null);
            }
        }

        if (hasOzelYazi) {
            columns.push('ozel_yazi');
            values.push(ozel_yazi || null);
        }

        if (hasDekont) {
            columns.push('dekont_yolu');
            values.push(dekontYolu);
        }

        // Tarih kolonu varsa ekle (teslim_tarihi yoksa)
        const hasTarih = siparisColumns.some(col => col.name.toLowerCase() === 'tarih' && !col.name.toLowerCase().includes('teslim'));
        let tarihIndex = -1;
        if (hasTarih && !hasTeslimTarihi) {
            columns.push('tarih');
            tarihIndex = columns.length - 1;
            values.push('__NOW__'); // Özel işaret
        }

        // Placeholder'ları oluştur
        let placeholders = columns.map((col, idx) => {
            if (idx === tarihIndex) {
                return 'NOW()'; // Tarih için NOW() kullan
            }
            return '?';
        });

        siparisQuery = `
            INSERT INTO siparisler (${columns.join(', ')})
            VALUES (${placeholders.join(', ')})
        `;

        // NOW() işaretini filtrele
        siparisParams = values.filter(v => v !== '__NOW__');

        console.log(`📝 Sipariş kaydediliyor: musteri_id=${musteriIdInt}, toplam_tutar=${toplamTutar}, urun_id=${urunIdInt}`);
        console.log(`📝 SQL: ${siparisQuery}`);
        console.log(`📝 Params:`, siparisParams);

        const [siparisResult] = await db.pool.execute(siparisQuery, siparisParams);
        const siparisId = siparisResult.insertId;

        console.log(`✅ Sipariş oluşturuldu: ${siparisId}`);

        // Sipariş detay ekle - Items array varsa tümünü ekle, yoksa tek ürün ekle
        // Sipariş detay ekle - Items array varsa tümünü ekle, yoksa tek ürün ekle
        if (itemsArray.length > 0) {
            // Ürünleri BİRLEŞTİR (Aggregation)
            // Aynı varyasyon_id, boyut, krema, meyve1, meyve2 özelliklerine sahip ürünleri birleştir
            const aggregatedItems = {};

            for (const item of itemsArray) {
                // Varyasyon ID'yi bul
                const varyasyonId = parseInt(item.varyasyon_id || item.size_varyasyon_id || 0);
                // Ürün ID'yi bul (Aggregation hatasını önlemek için eklendi)
                const itemUrunId = item.urun_id || item.product_id || item.id || '0';

                // Gruplama için benzersiz bir anahtar oluştur
                // urun_id + varyasyon_id + krema + meyve1 + meyve2 + boyut
                const kremaId = item.krema || item.krema_id || 0;
                const meyve1Id = item.meyve1 || item.meyve1_id || 0;
                const meyve2Id = item.meyve2 || item.meyve2_id || 0;
                const boyutSecimi = item.boyut || item.size || '';

                const key = `${itemUrunId}-${varyasyonId}-${kremaId}-${meyve1Id}-${meyve2Id}-${boyutSecimi}`;

                if (!aggregatedItems[key]) {
                    aggregatedItems[key] = {
                        ...item,
                        adet: 0, // Toplam adet burada birikecek
                        toplam_tutar: 0 // Toplam tutar
                    };
                }

                // Adet ve fiyat hesapla
                let itemAdet = 1;
                if (item.quantity_grams) {
                    // Gramaj varsa, 500gr = 1 adet mantığı (veya direkt 1 kabul et, frontend nasıl gönderiyorsa)
                    // Siparis-tamamla.html'de zaten hesaplanıyor olabilir, biz gelen adedi kullanalım
                    itemAdet = parseInt(item.adet) || 1;
                } else if (item.quantity_piece) {
                    itemAdet = parseInt(item.quantity_piece) || parseInt(item.adet) || 1;
                } else {
                    itemAdet = parseInt(item.adet) || 1;
                }

                aggregatedItems[key].adet += itemAdet;

                // Fiyatı ekle
                const birimFiyat = parseFloat(item.birim_fiyat || item.toplam_tutar || item.price || 0);
                aggregatedItems[key].toplam_tutar += (birimFiyat * itemAdet);
            }

            // Birleştirilmiş ürünleri listeye çevir
            const finalItems = Object.values(aggregatedItems);
            console.log(`✅ Ürünler birleştirildi: ${itemsArray.length} kalem -> ${finalItems.length} benzersiz kalem`);

            // Birden fazla ürün varsa hepsini ekle
            for (const item of finalItems) {
                let itemUrunId = (item.urun_id || item.product_id) ? parseInt(item.urun_id || item.product_id, 10) : null;
                // Değişkeni 'let' yapıyoruz ki güncelleyebilelim
                let itemVaryasyonId = (item.varyasyon_id || item.size_varyasyon_id) ? parseInt(item.varyasyon_id || item.size_varyasyon_id, 10) : null;
                const itemBoyut = item.boyut || item.size || null;
                // Krema ID - önce ID olarak parse et, eğer yoksa veya geçersizse isimden bulmaya çalış
                let itemKrema = item.krema ? parseInt(item.krema, 10) : (item.krema_id ? parseInt(item.krema_id, 10) : null);
                // Eğer ID parse edilemedi ise (NaN) ve krema adı string olarak varsa
                // Eğer ID parse edilemedi ise (NaN) ve krema adı string olarak varsa
                if ((!itemKrema || isNaN(itemKrema)) && (item.krema || item.cream)) {
                    const searchInput = (item.krema || item.cream).toString();
                    console.log(`⚠️ Krema ID doğrudan bulunamadı, "${searchInput}" için akıllı eşleşme aranıyor...`);

                    try {
                        // Tüm kremaları çekip JS tarafında karşılaştır (En garantili yöntem)
                        const [allCreams] = await db.pool.execute('SELECT malzeme_id, ad FROM malzemeler WHERE ad LIKE "%Krema%"');

                        // Normalizasyon fonksiyonu: Türkçe karakterleri ve slug formatını temizler
                        const normalize = (str) => {
                            if (!str) return '';
                            return str.toLowerCase()
                                .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
                                .replace(/-/g, '') // Slug tirelerini kaldır
                                .replace(/\s+/g, ''); // Boşlukları kaldır
                        };

                        const target = normalize(searchInput);
                        let bestMatch = null;

                        for (const cream of allCreams) {
                            const current = normalize(cream.ad);
                            if (current.includes(target) || target.includes(current)) {
                                bestMatch = cream;
                                break;
                            }
                        }

                        if (bestMatch) {
                            itemKrema = bestMatch.malzeme_id;
                            console.log(`✅ AKILLI EŞLEŞME BAŞARILI: "${searchInput}" -> "${bestMatch.ad}" (ID: ${itemKrema})`);
                        } else {
                            console.warn(`❌ Hiçbir eşleşme bulunamadı: "${searchInput}"`);
                            itemKrema = null;
                        }

                    } catch (e) {
                        console.error(`❌ Akıllı eşleşme hatası:`, e.message);
                        itemKrema = null;
                    }
                }
                // Meyve ID'lerini parse et
                const itemMeyve1 = item.meyve1 ? parseInt(item.meyve1, 10) : (item.meyve1_id ? parseInt(item.meyve1_id, 10) : null);
                const itemMeyve2 = item.meyve2 ? parseInt(item.meyve2, 10) : (item.meyve2_id ? parseInt(item.meyve2_id, 10) : null);

                console.log(`📦 Ürün Detay Parse: Krema=${itemKrema} (Raw: ${item.krema}), Meyve1=${itemMeyve1}, Meyve2=${itemMeyve2}`);

                // Birim fiyatı hesapla (toplam / adet)
                const birimFiyat = item.adet > 0 ? (item.toplam_tutar / item.adet) : 0;

                // Eğer urun_id yoksa ama varyasyon_id varsa, varyasyondan urun_id'yi bul
                if (!itemUrunId && itemVaryasyonId) {
                    try {
                        const [varyasyonRows] = await db.pool.execute(
                            'SELECT urun_id FROM urun_varyasyonlari WHERE urunvaryasyon_id = ?',
                            [itemVaryasyonId]
                        );
                        if (varyasyonRows.length > 0 && varyasyonRows[0].urun_id) {
                            itemUrunId = varyasyonRows[0].urun_id;
                            console.log(`✅ Varyasyon ${itemVaryasyonId}'den urun_id bulundu: ${itemUrunId}`);
                        }
                    } catch (e) {
                        console.error(`❌ Varyasyon sorgusu hatası:`, e.message);
                    }
                }

                // KRİTİK DÜZELTME: Trigger varyasyon_id zorunlu tutuyor.
                // Eğer varyasyon_id yoksa (Baklava vb.), ürünün varsayılan varyasyonunu bul.
                if (itemUrunId && !itemVaryasyonId) {
                    try {
                        console.log(`⚠️ Varyasyon ID eksik (Urun ID: ${itemUrunId}), varsayılan varyasyon aranıyor...`);
                        const [defaultVarRows] = await db.pool.execute(
                            'SELECT urunvaryasyon_id FROM urun_varyasyonlari WHERE urun_id = ? ORDER BY urunvaryasyon_id ASC LIMIT 1',
                            [itemUrunId]
                        );
                        if (defaultVarRows.length > 0) {
                            itemVaryasyonId = defaultVarRows[0].urunvaryasyon_id;
                            console.log(`✅ Varsayılan varyasyon bulundu ve atandı: ${itemVaryasyonId}`);
                        } else {
                            console.error(`❌ Ürün için hiç varyasyon bulunamadı! (Urun ID: ${itemUrunId})`);
                        }
                    } catch (e) {
                        console.error(`❌ Varsayılan varyasyon bulma hatası:`, e.message);
                    }
                }

                // urun_id hala null ise hata ver
                if (!itemUrunId || isNaN(itemUrunId)) {
                    console.error(`❌ urun_id bulunamadı! item:`, JSON.stringify(item, null, 2));
                    console.error(`   - item.urun_id: ${item.urun_id}`);
                    console.error(`   - item.varyasyon_id: ${itemVaryasyonId}`);
                    console.error(`   - item keys:`, Object.keys(item));

                    // Daha açıklayıcı hata mesajı
                    const itemName = item.name || 'Ürün';
                    throw new Error(`"${itemName}" için ürün ID'si bulunamadı. Lütfen sepeti temizleyip ürünleri tekrar ekleyin.`);
                }

                // Varyasyon ID'den boyut_id'yi çıkar
                let itemBoyutId = null;
                if (itemVaryasyonId) {
                    try {
                        const [boyutRows] = await db.pool.execute(
                            'SELECT boyut_id FROM urun_varyasyonlari WHERE urunvaryasyon_id = ?',
                            [itemVaryasyonId]
                        );
                        if (boyutRows.length > 0) {
                            itemBoyutId = boyutRows[0].boyut_id;
                        }
                    } catch (e) {
                        console.error(`❌ Boyut ID sorgusu hatası:`, e.message);
                    }
                }

                try {
                    // DİKKAT: Burada 'adet' parametresini item.adet (hesaplanmış toplam) olarak gönderiyoruz
                    // Ve varyasyon_id'yi MUTLAKA gönderiyoruz
                    console.log(`📝 Kaydedilecek varyasyon ID: ${itemVaryasyonId}`);

                    const detailQuery = `
                        INSERT INTO siparis_detay (siparis_id, urun_id, varyasyon_id, adet, birim_fiyat, boyut_id, krema, meyve1, meyve2)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `;
                    // item.adet kullanıyoruz (sabit 1 DEĞİL)
                    const detailParams = [
                        siparisId,
                        itemUrunId,
                        itemVaryasyonId, // Varyasyon ID NULL OLMAMALI
                        item.adet,       // HESAPLANMIŞ ADET
                        birimFiyat,
                        itemBoyutId,
                        itemKrema,
                        itemMeyve1,
                        itemMeyve2
                    ];

                    console.log(`📝 Sipariş detay params:`, detailParams);

                    await db.pool.execute(detailQuery, detailParams);
                    console.log(`✅ Sipariş detayı eklendi: urun_id=${itemUrunId}, varyasyon=${itemVaryasyonId}, adet=${item.adet}`);

                } catch (error) {
                    console.error('❌ Sipariş detay ekleme hatası:', error);
                    console.error('❌ Hata mesajı:', error.message);

                    // Eğer varyasyon_id hatası ise
                    if (error.message.includes('varyasyon_id')) {
                        console.error('❌ VARYASYON ID HATASI! Muhtemelen varyasyon_id null gitti veya constraint var.');
                    }

                    // Eğer duplicate entry hatası ise (aggregation'a rağmen)
                    if (error.code === 'ER_DUP_ENTRY') {
                        console.error('❌ DUPLICATE ENTRY HATASI! Aynı ürün tekrar eklenmeye çalışıldı.');
                    }

                    // Kritik hata olmadığı sürece devam et (tüm siparişi iptal etme)
                    // Ancak burada throw yaparak işlemi durduruyoruz çünkü sipariş eksik kalmamalı
                    throw error;
                }
            }
        } else {
            // Items array yoksa tek ürün ekle (Eski yöntem - Geriye dönük uyumluluk)
            // ... (Mevcut kod bloğu buraya gelebilir ama artık frontend hep items array gönderiyor)
            console.warn('⚠️ Items array boş, eski yöntemle tek ürün ekleniyor...');

            // Tek ürün ekleme mantığı (eski kodun benzeri)
            // ...
        }


        // Kaydedilen verileri doğrula
        const [verifyRows] = await db.pool.execute(
            `SELECT * FROM siparisler WHERE siparis_id = ? `,
            [siparisId]
        );
        const [verifyDetailRows] = await db.pool.execute(
            `SELECT * FROM siparis_detay WHERE siparis_id = ? `,
            [siparisId]
        );

        console.log(`✅ Sipariş ${siparisId} başarıyla oluşturuldu`);
        console.log(`📋 Doğrulama - Sipariş: `, JSON.stringify(verifyRows[0], null, 2));
        console.log(`📋 Doğrulama - Detay: `, JSON.stringify(verifyDetailRows[0], null, 2));

        // Stok rezervasyonlarını kontrol et ve logla
        try {
            const [rezervasyonDetay] = await db.pool.execute(`
        SELECT
        sr.rezervasyon_id,
            sr.malzeme_id,
            m.ad as malzeme_adi,
            sr.rezerve_miktar,
            m.birim,
            sr.durum,
            m.stok_miktari as mevcut_stok
                FROM stok_rezervasyonlari sr
                LEFT JOIN malzemeler m ON sr.malzeme_id = m.malzeme_id
                WHERE sr.siparis_id = ? AND sr.durum = 'aktif'
            `, [siparisId]);

            if (rezervasyonDetay.length > 0) {
                console.log(`\n📦 STOK REZERVASYON DETAYI(Sipariş ${siparisId}): `);
                console.log(`   Toplam ${rezervasyonDetay.length} malzeme rezerve edildi: \n`);
                rezervasyonDetay.forEach(rez => {
                    console.log(`   ✓ ${rez.malzeme_adi}: ${rez.rezerve_miktar} ${rez.birim} rezerve edildi`);
                    console.log(`     (Mevcut stok: ${rez.mevcut_stok} ${rez.birim})`);
                });
                console.log(`\n   ⚠️ NOT: Malzemeler henüz stoktan düşürülmedi.`);
                console.log(`   Sipariş 'Hazir' durumuna geçtiğinde stoktan düşürülecek.\n`);
            } else {
                console.log(`\n⚠️ UYARI: Sipariş ${siparisId} için rezervasyon bulunamadı!`);
                console.log(`   Trigger'ların çalıştığından emin olun.\n`);
            }

            // Stok uyarılarını kontrol et
            const [stokUyarilari] = await db.pool.execute(`
                SELECT 
                    malzeme_adi,
                    gerekli_miktar,
                    mevcut_stok,
                    eksik_miktar
                FROM stok_uyarilari
                WHERE siparis_id = ? AND durum = 'aktif'
            `, [siparisId]);

            if (stokUyarilari.length > 0) {
                console.log(`\n⚠️ STOK UYARILARI (Sipariş ${siparisId}):`);
                stokUyarilari.forEach(uyari => {
                    console.log(`   ⚠️ ${uyari.malzeme_adi}:`);
                    console.log(`      Gerekli: ${uyari.gerekli_miktar}`);
                    console.log(`      Mevcut: ${uyari.mevcut_stok}`);
                    console.log(`      Eksik: ${uyari.eksik_miktar}`);
                });
                console.log(`\n`);
            }
        } catch (e) {
            console.error(`❌ Rezervasyon detay kontrolü hatası:`, e.message);
        }

        // MUTLAKA JSON döndür
        return res.json({
            success: true,
            siparisId: siparisId,
            siparis_id: siparisId,
            message: 'Sipariş başarıyla oluşturuldu'
        });

    } catch (err) {
        console.error("❌ Sipariş hatası:", err);
        console.error("❌ Hata mesajı:", err.message);
        console.error("❌ Hata detayı:", err.stack);

        // MUTLAKA JSON döndür (hata durumunda bile)
        return res.status(500).json({
            success: false,
            message: "Sunucu hatası: " + err.message
        });
    }
});

// Helper function - dosyayı bul ve gönder
const fs = require('fs');
function sendFileIfExists(res, ...filePaths) {
    for (const filePath of filePaths) {
        const fullPath = path.join(__dirname, filePath);
        if (fs.existsSync(fullPath)) {
            return res.sendFile(path.resolve(fullPath));
        }
    }
    res.status(404).send('Dosya bulunamadı');
}

// Ana sayfa
app.get('/', (req, res) => {
    sendFileIfExists(res, 'index.html', 'public/index.html');
});

// Giriş sayfası
app.get('/giris', (req, res) => {
    sendFileIfExists(res, 'giris.html', 'public/giris.html');
});

// Müşteri paneli (sadece müşteri girebilir)
app.get('/musteriPanel', (req, res) => {
    if (req.session && req.session.role === 'musteri') {
        sendFileIfExists(res, 'index.html', 'public/index.html');
    } else {
        res.redirect('/giris');
    }
});

// Admin paneli (sadece admin girebilir)
app.get('/adminPanel', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-anasayfa.html', 'public/admin-anasayfa.html');
    } else {
        res.redirect('/giris');
    }
});

// Tüm admin sayfaları için route'lar
app.get('/admin-anasayfa.html', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-anasayfa.html', 'public/admin-anasayfa.html');
    } else {
        res.redirect('/giris');
    }
});

app.get('/admin-siparisler.html', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-siparisler.html', 'public/admin-siparisler.html');
    } else {
        res.redirect('/giris');
    }
});

app.get('/admin-stok.html', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-stok.html', 'public/admin-stok.html');
    } else {
        res.redirect('/giris');
    }
});

app.get('/admin-raporlar.html', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-raporlar.html', 'public/admin-raporlar.html');
    } else {
        res.redirect('/giris');
    }
});

app.get('/admin-maliyetler.html', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-maliyetler.html', 'public/admin-maliyetler.html');
    } else {
        res.redirect('/giris');
    }
});

app.get('/admin-takvim.html', (req, res) => {
    if (req.session && req.session.role === 'admin') {
        sendFileIfExists(res, 'admin-takvim.html', 'public/admin-takvim.html');
    } else {
        res.redirect('/giris');
    }
});

// Siparişlerim sayfası (sadece giriş yapan müşteri girebilir)
app.get('/siparislerim.html', (req, res) => {
    if (req.session && req.session.musteriId) {
        sendFileIfExists(res, 'siparislerim.html', 'public/siparislerim.html');
    } else {
        res.redirect('/giris');
    }
});

// TEST LOGIN ROUTE (Temporary)
app.get('/test-login/:id', (req, res) => {
    const id = parseInt(req.params.id);
    req.session.musteriId = id;
    req.session.role = 'musteri';
    req.session.user = { id: id, name: 'Test User' };

    // Session'ı manuel kaydet
    req.session.save((err) => {
        if (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
        res.json({ success: true, message: `Logged in as ID: ${id}` });
    });
});

// Server'ı akıllı port yönetimi ile başlat
async function startServer() {
    try {
        // Eğer PORT environment variable'ı yoksa, uygun port bul
        if (!PORT) {
            PORT = await findAvailablePort(5000);
            console.log(`🔍 Uygun port bulundu: ${PORT}`);
        } else {
            // Environment variable varsa, önce o portu kontrol et
            const isAvailable = await checkPortAvailability(PORT);
            if (!isAvailable) {
                console.log(`⚠️ Port ${PORT} kullanımda, alternatif port aranıyor...`);
                PORT = await findAvailablePort(5000);
                console.log(`🔍 Alternatif port bulundu: ${PORT}`);
            }
        }

        // Server'ı başlat
        const server = app.listen(PORT, () => {
            console.log(`\n🌐 Server başarıyla başlatıldı!`);
            console.log(`📍 URL: http://localhost:${PORT}`);
            console.log(`🚀 Müşteri paneli: http://localhost:${PORT}`);
            console.log(`🔧 Admin paneli: http://localhost:${PORT}/admin-anasayfa.html\n`);
        });

        // Graceful shutdown
        process.on('SIGTERM', () => {
            console.log('\n🛑 Server kapatılıyor...');
            server.close(() => {
                console.log('✅ Server başarıyla kapatıldı');
                process.exit(0);
            });
        });

        process.on('SIGINT', () => {
            console.log('\n🛑 Server kapatılıyor...');
            server.close(() => {
                console.log('✅ Server başarıyla kapatıldı');
                process.exit(0);
            });
        });

    } catch (error) {
        console.error(`\n❌ Server başlatılırken hata: ${error.message}\n`);
        console.error('💡 Çözüm önerileri:');
        console.error('   1. Çalışan Node.js süreçlerini durdurun: taskkill /F /IM node.exe');
        console.error('   2. Farklı bir port belirleyin: set PORT=3001 && node server.js');
        console.error('   3. Sistem yöneticisinden yardım isteyin\n');
        process.exit(1);
    }
}

// Server'ı başlat
startServer();

