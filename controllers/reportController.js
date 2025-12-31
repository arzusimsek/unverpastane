const db = require('../config/db');

// En çok satılan pasta temaları (Pie Chart için)
async function getCakesCategories(req, res) {
    try {
        console.log('📊 En çok satılan pasta temaları getiriliyor (Siparişlere göre)...');

        // Önce urunler tablosundaki kategori kolonunu kontrol et
        const productTable = db.getProductTable();
        let kategoriColumn = 'kategori';

        if (productTable && productTable.categoryColumn) {
            kategoriColumn = productTable.categoryColumn;
            console.log(`✅ Kategori kolonu tespit edildi: ${kategoriColumn}`);
        } else {
            console.log(`⚠️ Kategori kolonu otomatik tespit edilemedi, varsayılan kullanılıyor: ${kategoriColumn}`);
        }

        // Ürünler tablosunun ID kolonunu dinamik olarak tespit et
        const urunIdColumn = await db.detectTableIdColumn('urunler');
        console.log(`✅ urunler tablosu ID kolonu: ${urunIdColumn}`);

        // Siparişlere göre pasta kategorilerini getir ve adetlerini topla
        // Sadece siparis_detay'dan gelen veriler kullanılacak (siparişlere göre)
        // Kullanıcının istediği sorgu: kategori LIKE '%pasta%'
        // Tüm pasta kategorilerini kapsamak için daha esnek filtreleme
        const query = `
            SELECT 
                u.${kategoriColumn} AS pasta_turu,
                SUM(sd.adet) AS toplam_satis
            FROM siparis_detay sd
            INNER JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.urunvaryasyon_id
            INNER JOIN urunler u ON uv.urun_id = u.${urunIdColumn}
            WHERE u.${kategoriColumn} IS NOT NULL 
              AND (
                  LOWER(u.${kategoriColumn}) LIKE '%pasta%' 
                  OR LOWER(u.${kategoriColumn}) LIKE '%past%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%doğum%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%düğün%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%nişan%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%figürlü%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%klasik%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%gurme%'
              )
            GROUP BY u.${kategoriColumn}
            ORDER BY toplam_satis DESC
        `;

        console.log('🔍 SQL Sorgusu çalıştırılıyor...');
        console.log('📋 Sorgu:', query.replace(/\s+/g, ' ').trim());
        const [rows] = await db.pool.execute(query);
        console.log(`✅ ${rows.length} adet pasta kategorisi bulundu`);

        // Debug: Ham verileri göster
        if (rows.length > 0) {
            console.log('📊 Ham veri:');
            rows.forEach((row, index) => {
                console.log(`   ${index + 1}. Kategori: "${row.pasta_turu || row.kategori || 'NULL'}", Toplam Satış: ${row.toplam_satis || 0}`);
            });
        } else {
            console.warn('⚠️ Hiç kayıt bulunamadı. Veritabanında pasta kategorisi içeren siparişler var mı kontrol edin.');
        }

        if (rows.length === 0) {
            console.warn('⚠️ Hiç pasta kategorisi bulunamadı. Veritabanını kontrol edin.');
            return res.json({
                success: true,
                categories: [],
                labels: [],
                values: []
            });
        }

        // Tüm kategorileri işle (hiçbirini atlama)
        const categories = rows.map(row => {
            const kategori = row.pasta_turu || row.kategori || 'Bilinmeyen Kategori';
            const toplam_satis = parseInt(row.toplam_satis) || 0;

            console.log(`   - ${kategori}: ${toplam_satis} adet`);

            return {
                kategori: kategori,
                toplam_satis: toplam_satis
            };
        });

        console.log(`📦 Toplam ${categories.length} kategori işlendi:`);
        categories.forEach((cat, index) => {
            console.log(`   ${index + 1}. ${cat.kategori}: ${cat.toplam_satis} adet`);
        });

        // Labels ve values oluştur
        const labels = categories.map(c => c.kategori);
        const values = categories.map(c => c.toplam_satis);

        return res.json({
            success: true,
            categories: categories,
            labels: labels,
            values: values
        });

    } catch (error) {
        console.error('❌ Pasta kategorileri getirilirken hata:', error);
        console.error('Hata detayı:', error.message);
        console.error('Stack trace:', error.stack);
        return res.status(500).json({
            success: false,
            message: 'Pasta kategorileri getirilirken bir hata oluştu: ' + error.message,
            categories: [],
            labels: [],
            values: []
        });
    }
}

// En çok kullanılan malzemeler (Bar Chart için)
async function getCakesMaterials(req, res) {
    try {
        console.log('📊 En çok kullanılan malzemeler getiriliyor...');

        // Önce receteler tablosunu kontrol et
        const tables = await db.getTables();
        console.log('📋 Mevcut tablolar:', tables);

        // getTables fonksiyonunu doğru şekilde kullan

        let recipeTableName = null;
        let recipeColumns = null;

        // Recete tablosunu bul
        const recipeKeywords = ['recete', 'recipe', 'urun_malzeme', 'urunmalzeme'];
        for (const tableName of tables) {
            const tableNameLower = tableName.toLowerCase();
            if (recipeKeywords.some(keyword => tableNameLower.includes(keyword))) {
                recipeTableName = tableName;
                recipeColumns = await db.getTableColumns(tableName);
                console.log(`✅ Reçete tablosu bulundu: ${tableName}`);
                break;
            }
        }

        if (!recipeTableName) {
            console.warn('⚠️ Reçete tablosu bulunamadı. Malzeme kullanımı hesaplanamıyor.');
            return res.json({
                success: true,
                materials: [],
                labels: [],
                values: []
            });
        }

        // Kolon isimlerini tespit et
        const columnNames = recipeColumns.map(col => col.name.toLowerCase());

        const varyasyonIdColumn = recipeColumns.find(col =>
            ['varyasyon_id', 'varyasyonid', 'variation_id'].some(k => col.name.toLowerCase().includes(k))
        )?.name;

        const malzemeIdColumn = recipeColumns.find(col =>
            ['malzeme_id', 'malzemeid', 'material_id'].some(k => col.name.toLowerCase().includes(k))
        )?.name;

        const miktarColumn = recipeColumns.find(col =>
            ['miktar', 'amount', 'quantity', 'malzeme_miktari'].some(k => col.name.toLowerCase().includes(k))
        )?.name;

        if (!varyasyonIdColumn || !malzemeIdColumn || !miktarColumn) {
            console.warn('⚠️ Reçete tablosunda gerekli kolonlar bulunamadı.');
            return res.json({
                success: true,
                materials: [],
                labels: [],
                values: []
            });
        }

        // Malzemeler tablosunu al
        const materialTable = db.getMaterialTable();
        if (!materialTable) {
            console.warn('⚠️ Malzemeler tablosu bulunamadı.');
            return res.json({
                success: true,
                materials: [],
                labels: [],
                values: []
            });
        }

        // Kategori kolonunu dinamik olarak al
        const productTable = db.getProductTable();
        let kategoriColumn = 'kategori';
        if (productTable && productTable.categoryColumn) {
            kategoriColumn = productTable.categoryColumn;
        }

        // ID kolonlarını dinamik olarak tespit et
        const urunIdColumn = await db.detectTableIdColumn('urunler');
        const malzemeIdColumnDetected = await db.detectTableIdColumn('malzemeler');
        const urunvaryasyonIdColumn = await db.detectTableIdColumn('urun_varyasyonlari');

        console.log(`✅ ID kolonları tespit edildi:`);
        console.log(`   - urunler: ${urunIdColumn}`);
        console.log(`   - malzemeler: ${malzemeIdColumnDetected}`);
        console.log(`   - urun_varyasyonlari: ${urunvaryasyonIdColumn}`);

        // Sorguyu oluştur: sipariş detayları × urun_varyasyonlari × urunler × reçete × malzemeler
        // JOIN sırası: siparis_detay -> urun_varyasyonlari -> urunler -> receteler -> malzemeler
        const query = `
            SELECT 
                m.${materialTable.nameColumn} AS malzeme_adi,
                SUM(sd.adet * r.${miktarColumn}) AS toplam_kullanim
            FROM siparis_detay sd
            INNER JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.${urunvaryasyonIdColumn}
            INNER JOIN urunler u ON uv.urun_id = u.${urunIdColumn}
            INNER JOIN ${recipeTableName} r ON r.${varyasyonIdColumn} = uv.${urunvaryasyonIdColumn}
            INNER JOIN ${materialTable.tableName} m ON r.${malzemeIdColumn} = m.${malzemeIdColumnDetected}
            WHERE u.${kategoriColumn} IS NOT NULL
              AND (
                  LOWER(u.${kategoriColumn}) LIKE '%pasta%' 
                  OR LOWER(u.${kategoriColumn}) LIKE '%past%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%doğum%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%düğün%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%nişan%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%figürlü%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%klasik%'
                  OR LOWER(u.${kategoriColumn}) LIKE '%gurme%'
              )
            GROUP BY m.${materialTable.nameColumn}
            ORDER BY toplam_kullanim DESC
            LIMIT 10
        `;

        console.log('🔍 SQL Sorgusu çalıştırılıyor...');
        const [rows] = await db.pool.execute(query);
        console.log(`✅ ${rows.length} adet malzeme bulundu`);

        const materials = rows.map(row => ({
            malzeme_adi: row.malzeme_adi || 'Bilinmeyen Malzeme',
            toplam_kullanim: parseFloat(row.toplam_kullanim) || 0
        }));

        console.log('📦 Malzemeler:', materials);

        return res.json({
            success: true,
            materials: materials,
            labels: materials.map(m => m.malzeme_adi),
            values: materials.map(m => m.toplam_kullanim)
        });

    } catch (error) {
        console.error('❌ Malzemeler getirilirken hata:', error);
        console.error('Hata detayı:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Malzemeler getirilirken bir hata oluştu: ' + error.message,
            materials: [],
            labels: [],
            values: []
        });
    }
}

// Yıllık sipariş yoğunluğu (Line Chart için)
async function getOrdersMonthly(req, res) {
    try {
        console.log('📊 Yıllık sipariş yoğunluğu getiriliyor...');

        // Aylık sipariş sayılarını getir - Sadece mevcut yıl için
        // Önce siparisler tablosundaki tarih kolonunu kontrol et
        const tables = await db.getTables();
        let tarihColumn = 'siparis_tarihi';

        // Tarih kolonunu otomatik tespit et
        if (tables.includes('siparisler')) {
            const columns = await db.getTableColumns('siparisler');
            const tarihColumns = columns.filter(col => {
                const colName = col.name.toLowerCase();
                return ['tarih', 'date', 'siparis_tarihi', 'olusturma_tarihi', 'created_at'].some(k => colName.includes(k));
            });
            if (tarihColumns.length > 0) {
                tarihColumn = tarihColumns[0].name;
                console.log(`✅ Tarih kolonu tespit edildi: ${tarihColumn}`);
            }
        }

        // Mevcut yıl için aylık sipariş sayılarını getir
        const currentYear = new Date().getFullYear();
        const query = `
            SELECT 
                MONTH(${tarihColumn}) AS ay,
                COUNT(*) AS siparis_sayisi
            FROM siparisler
            WHERE ${tarihColumn} IS NOT NULL
              AND YEAR(${tarihColumn}) = ?
            GROUP BY ay
            ORDER BY ay
        `;

        console.log(`📅 ${currentYear} yılı için aylık sipariş verileri getiriliyor...`);

        console.log('🔍 SQL Sorgusu çalıştırılıyor...');
        console.log('📋 Sorgu:', query.replace(/\s+/g, ' ').trim());
        const [rows] = await db.pool.execute(query, [currentYear]);
        console.log(`✅ ${rows.length} adet ay verisi bulundu (${currentYear} yılı)`);

        // Tüm aylar için veri hazırla (12 ay)
        const monthNames = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
            'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

        // Aylık verileri map'e çevir
        const monthlyData = new Map();
        rows.forEach(row => {
            const ay = parseInt(row.ay);
            const count = parseInt(row.siparis_sayisi) || 0;
            monthlyData.set(ay, count);
        });

        // Tüm aylar için veri oluştur (yoksa 0)
        const values = [];
        for (let i = 1; i <= 12; i++) {
            values.push(monthlyData.get(i) || 0);
        }

        console.log('📦 Aylık sipariş verileri:', values);

        return res.json({
            success: true,
            labels: monthNames,
            values: values
        });

    } catch (error) {
        console.error('❌ Aylık sipariş verileri getirilirken hata:', error);
        console.error('Hata detayı:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Aylık sipariş verileri getirilirken bir hata oluştu: ' + error.message,
            labels: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
            values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        });
    }
}



// Aylık Stok Kullanım Raporu
async function getStockUsage(req, res) {
    try {
        console.log('📊 Stok kullanım raporu getiriliyor...');
        const month = req.query.month || new Date().getMonth() + 1; // 1-12
        const year = req.query.year || new Date().getFullYear();

        const query = `
            SELECT 
                m.ad as malzeme_adi,
                m.birim,
                SUM(sd.adet * r.miktar) as toplam_kullanim
            FROM siparis_detay sd
            JOIN siparisler s ON sd.siparis_id = s.siparis_id
            JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.urunvaryasyon_id
            JOIN receteler r ON uv.urunvaryasyon_id = r.varyasyon_id
            JOIN malzemeler m ON r.malzeme_id = m.malzeme_id
            WHERE MONTH(s.tarih) = ? AND YEAR(s.tarih) = ?
            GROUP BY m.malzeme_id, m.ad, m.birim
            ORDER BY toplam_kullanim DESC
            LIMIT 15
        `;

        const [rows] = await db.pool.execute(query, [month, year]);

        return res.json({
            success: true,
            labels: rows.map(r => r.malzeme_adi),
            values: rows.map(r => r.toplam_kullanim),
            units: rows.map(r => r.birim)
        });

    } catch (error) {
        console.error('❌ Stok kullanım raporu hatası:', error);
        return res.json({ success: false, labels: [], values: [], message: error.message });
    }
}

// Günlük Ciro Analizi (Haftanın Günlerine Göre)
async function getDailyRevenueStats(req, res) {
    try {
        console.log('📊 Günlük ciro analizi getiriliyor (Haftanın günlerine göre)...');
        // Haftanın günlerine göre grupla (Pazartesi, Salı vs.) ve ortalama/toplam ciro al
        // DAYOFWEEK: 1=Pazar, 2=Pazartesi, ... 7=Cumartesi
        const query = `
            SELECT 
                DAYOFWEEK(tarih) as gun_index,
                CASE DAYOFWEEK(tarih)
                    WHEN 2 THEN 'Pazartesi'
                    WHEN 3 THEN 'Salı'
                    WHEN 4 THEN 'Çarşamba'
                    WHEN 5 THEN 'Perşembe'
                    WHEN 6 THEN 'Cuma'
                    WHEN 7 THEN 'Cumartesi'
                    WHEN 1 THEN 'Pazar'
                END as gun_adi,
                SUM(toplam_tutar) as toplam_ciro,
                COUNT(*) as siparis_sayisi
            FROM siparisler
            WHERE tarih >= DATE_SUB(CURDATE(), INTERVAL 3 MONTH) -- Son 3 aylık veri trendi
            GROUP BY DAYOFWEEK(tarih)
            ORDER BY FIELD(gun_index, 2, 3, 4, 5, 6, 7, 1) -- Pazartesi'den başla
        `;

        const [rows] = await db.pool.execute(query);

        // Eksik günleri tamamla (eğer o gün hiç sipariş yoksa)
        const daysOrder = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
        const completedRows = daysOrder.map(day => {
            const found = rows.find(r => r.gun_adi === day);
            return found || { gun_adi: day, toplam_ciro: 0, siparis_sayisi: 0 };
        });

        // --- EK: Bu Ayın Gerçek Toplam Cirosunu Hesapla (Online + Kafe) ---
        const currentYear = new Date().getFullYear();
        const currentMonth = new Date().getMonth() + 1;

        // 1. Online Sipariş Cirosu (Bu Ay)
        const [onlineRevenueRows] = await db.pool.execute(`
            SELECT SUM(toplam_tutar) as total 
            FROM siparisler 
            WHERE YEAR(tarih) = ? AND MONTH(tarih) = ?
        `, [currentYear, currentMonth]);

        // 2. Kafe Satış Cirosu (Bu Ay)
        const [cafeRevenueRows] = await db.pool.execute(`
            SELECT SUM(toplam_tutar) as total 
            FROM kafe_satislari 
            WHERE YEAR(satis_tarihi) = ? AND MONTH(satis_tarihi) = ?
        `, [currentYear, currentMonth]);

        const totalOnline = parseFloat(onlineRevenueRows[0].total) || 0;
        const totalCafe = parseFloat(cafeRevenueRows[0].total) || 0;
        const grandTotal = totalOnline + totalCafe;

        return res.json({
            success: true,
            labels: completedRows.map(r => r.gun_adi),
            values: completedRows.map(r => r.toplam_ciro),
            counts: completedRows.map(r => r.siparis_sayisi),
            totalMonthlyRevenue: grandTotal // Yeni eklenen alan
        });

    } catch (error) {
        console.error('❌ Günlük ciro analizi hatası:', error);
        return res.json({ success: false, labels: [], values: [], message: error.message });
    }
}

// Günlük Müşteri/Sipariş Sayısı Grafiği (Son 30 Gün)
async function getDailyCustomerStats(req, res) {
    try {
        console.log('📊 Günlük müşteri trafiği getiriliyor...');
        const query = `
            SELECT 
                DATE_FORMAT(tarih, '%d-%m') as gun,
                COUNT(*) as siparis_sayisi,
                COUNT(DISTINCT musteri_id) as musteri_sayisi
            FROM siparisler
            WHERE tarih >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
            GROUP BY DATE(tarih)
            ORDER BY DATE(tarih) ASC
        `;

        const [rows] = await db.pool.execute(query);

        // Son 30 günün özetini de hesapla
        const [summaryRows] = await db.pool.execute(`
            SELECT 
                COUNT(*) as total_orders,
                COUNT(DISTINCT musteri_id) as total_customers
            FROM siparisler
            WHERE tarih >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        `);

        return res.json({
            success: true,
            labels: rows.map(r => r.gun),
            orderCounts: rows.map(r => r.siparis_sayisi),
            customerCounts: rows.map(r => r.musteri_sayisi),
            // Özet veriler
            totalOrdersPeriod: summaryRows[0].total_orders,
            totalDistinctCustomers: summaryRows[0].total_customers
        });

    } catch (error) {
        console.error('❌ Müşteri trafiği raporu hatası:', error);
        return res.json({ success: false, labels: [], orderCounts: [], customerCounts: [], message: error.message });
    }
}

// Kafe Satış Analizi ve Öneriler
async function getCafeAnalysis(req, res) {
    try {
        console.log('📊 Kafe analiz verileri ve öneriler hazırlanıyor...');
        const bugun = new Date().toISOString().split('T')[0];

        // 1. Günlük stok durumunu çek
        const [stoklar] = await db.pool.execute(`
            SELECT 
                kgs.urun_id, 
                kgs.stok_miktari as stock, 
                u.ad as name, 
                u.kategori as category,
                (SELECT MIN(fiyat) FROM urun_varyasyonlari WHERE urun_id = kgs.urun_id) as price
            FROM kafe_gunluk_stok kgs
            JOIN urunler u ON kgs.urun_id = u.urun_id
            WHERE DATE(kgs.tarih) = ?
        `, [bugun]);

        // 2. Günlük satışları çek
        const [satislar] = await db.pool.execute(`
            SELECT 
                urun_id, 
                SUM(miktar) as total_sold
            FROM kafe_satislari
            WHERE DATE(satis_tarihi) = ?
            GROUP BY urun_id
        `, [bugun]);

        // Satış verilerini map'e çevir (hızlı erişim için)
        const salesMap = {};
        satislar.forEach(s => {
            salesMap[s.urun_id] = parseInt(s.total_sold) || 0;
        });

        // 3. Verileri birleştir ve frontend formatına hazırla
        const cafeData = {};

        // Veritabanından gelen verileri işle
        stoklar.forEach(item => {
            const sold = salesMap[item.urun_id] || 0;
            const initialStock = item.stock + sold; // Mevcut stok + satılan = Başlangıç stoğu (yaklaşık)

            const productData = {
                id: item.urun_id,
                name: item.name,
                category: item.category,
                initialStock: initialStock,
                sold: sold,
                remaining: item.stock,
                revenue: sold * (item.price || 0)
            };

            // Kategoriye göre grupla
            const categoryKey = normalizeCategory(item.category);
            if (!cafeData[categoryKey]) {
                cafeData[categoryKey] = [];
            }
            cafeData[categoryKey].push(productData);
        });

        // Eğer bugün hiç stok kaydı yoksa (cron çalışmadıysa veya ilk giriş), 
        // fallback olarak ürünler tablosundan çekip varsayılan değerler döndürebiliriz
        if (stoklar.length === 0) {
            console.warn('⚠️ Bugün için stok kaydı bulunamadı, ürünler tablosundan çekiliyor...');
            const [tumUrunler] = await db.pool.execute(`
                SELECT u.urun_id, u.ad, u.kategori, 
                (SELECT MIN(fiyat) FROM urun_varyasyonlari WHERE urun_id = u.urun_id) as fiyat 
                FROM urunler u 
                WHERE u.kategori IS NOT NULL
            `);

            tumUrunler.forEach(item => {
                // Kafe kategorilerini filtrele
                if (isCafeCategory(item.kategori)) {
                    const categoryKey = normalizeCategory(item.kategori);
                    if (!cafeData[categoryKey]) {
                        cafeData[categoryKey] = [];
                    }
                    cafeData[categoryKey].push({
                        id: item.urun_id,
                        name: item.ad,
                        category: item.category,
                        initialStock: 20, // Varsayılan
                        sold: 0,
                        remaining: 20,
                        revenue: 0
                    });
                }
            });
        }

        return res.json({
            success: true,
            cafeData: cafeData
        });

    } catch (error) {
        console.error('❌ Kafe analiz hatası:', error);
        return res.json({ success: false, cafeData: {}, message: error.message });
    }
}

// Helper: Kategori normalleştirme (basit eşleştirme)
function normalizeCategory(categoryName) {
    if (!categoryName) return 'diger';
    const cat = categoryName.toLowerCase();
    if (cat.includes('pasta')) return 'pasta';
    if (cat.includes('sütlü') || cat.includes('sutlu')) return 'sutlu';
    if (cat.includes('içecek') || cat.includes('icecek')) return 'icecek';
    if (cat.includes('şerbet') || cat.includes('serbet')) return 'serbetli';
    if (cat.includes('ekler')) return 'ekler';
    if (cat.includes('kurabiye')) return 'kurabiye';
    return 'diger';
}

// Helper: Kafe kategorisi mi?
function isCafeCategory(categoryName) {
    if (!categoryName) return false;
    const cat = categoryName.toLowerCase();
    return cat.includes('pasta') || cat.includes('sütlü') || cat.includes('sutlu') ||
        cat.includes('içecek') || cat.includes('icecek') || cat.includes('şerbet') ||
        cat.includes('serbet') || cat.includes('ekler') || cat.includes('kurabiye');
}

// Online Siparişler Analizi (Bu Ay)
async function getOnlineOrdersAnalysis(req, res) {
    try {
        console.log('📊 Online sipariş analizi getiriliyor (Bu Ay)...');
        const currentYear = new Date().getFullYear();
        const currentMonth = new Date().getMonth() + 1;

        // 1. Bu ayın toplam cirosunu ve karını hesapla
        // Not: Gerçek maliyet verisi karmaşık olabilir (reçetelerden hesaplanmalı). 
        // Şimdilik sadece Ciro üzerinden gidiyoruz, gerekirse maliyet eklenebilir.
        const [revenueRows] = await db.pool.execute(`
            SELECT 
                SUM(toplam_tutar) as total_revenue,
                COUNT(*) as total_orders
            FROM siparisler 
            WHERE YEAR(tarih) = ? AND MONTH(tarih) = ?
        `, [currentYear, currentMonth]);

        const totalRevenue = parseFloat(revenueRows[0].total_revenue) || 0;
        const totalOrders = revenueRows[0].total_orders || 0;

        // 2. Bu ayın gerçek maliyetini hesapla (Reçeteler üzerinden)
        // Formül: Sipariş Adeti * Reçete Miktarı * Malzeme Birim Maliyeti
        const [costRows] = await db.pool.execute(`
            SELECT 
                SUM(sd.adet * r.miktar * m.maliyet) as total_cost
            FROM siparis_detay sd
            JOIN siparisler s ON sd.siparis_id = s.siparis_id
            JOIN receteler r ON sd.varyasyon_id = r.varyasyon_id
            JOIN malzemeler m ON r.malzeme_id = m.malzeme_id
            WHERE YEAR(s.tarih) = ? AND MONTH(s.tarih) = ?
        `, [currentYear, currentMonth]);

        const totalCost = parseFloat(costRows[0].total_cost) || 0;
        const totalProfit = totalRevenue - totalCost;

        // 2. Kategori bazlı satış analizi
        // Ürünlerin kategorilerine göre satış dağılımı
        const productTable = db.getProductTable();
        const kategoriColumn = productTable ? productTable.categoryColumn : 'kategori';
        const urunIdColumn = await db.detectTableIdColumn('urunler');

        const query = `
            SELECT 
                u.${kategoriColumn} as category,
                SUM(sd.adet) as totalQuantity,
                SUM(sd.birim_fiyat * sd.adet) as categoryRevenue,
                COUNT(DISTINCT s.siparis_id) as orderCount
            FROM siparis_detay sd
            JOIN siparisler s ON sd.siparis_id = s.siparis_id
            JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.urunvaryasyon_id
            JOIN urunler u ON uv.urun_id = u.${urunIdColumn}
            WHERE YEAR(s.tarih) = ? AND MONTH(s.tarih) = ?
            GROUP BY u.${kategoriColumn}
            ORDER BY categoryRevenue DESC
        `;

        const [categoryRows] = await db.pool.execute(query, [currentYear, currentMonth]);

        return res.json({
            success: true,
            totalRevenue: totalRevenue,
            totalCost: totalCost,
            totalProfit: totalProfit,
            categorySales: categoryRows
        });

    } catch (error) {
        console.error('❌ Online sipariş analizi hatası:', error);
        return res.json({
            success: false,
            totalRevenue: 0,
            totalCost: 0,
            totalProfit: 0,
            categorySales: [],
            message: error.message
        });
    }
}

module.exports = {
    getCakesCategories,
    getCakesMaterials,
    getOrdersMonthly,
    getStockUsage,
    getDailyRevenueStats,
    getDailyCustomerStats,
    getCafeAnalysis,
    getOnlineOrdersAnalysis
};

