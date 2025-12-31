const db = require('../config/db');

// Varsayılan malzeme fiyatları
function getDefaultPrice(materialName) {
    const defaultPrices = {
        'Un': 8.50,
        'Toz Şeker': 12.00,
        'Yumurta': 2.50,
        'Süt': 15.00,
        'Tereyağı': 85.00,
        'Krema': 25.00,
        'Bitter Çikolata': 120.00,
        'Beyaz Çikolata': 130.00,
        'Kakao': 45.00,
        'Şeker Hamuru': 35.00,
        'Frambuaz': 80.00,
        'Frambuazlı Krema': 40.00,
        'Çilek': 25.00,
        'Muz': 18.00,
        'Şeftali': 30.00,
        'Karışık Meyve': 35.00,
        'Fındık': 95.00,
        'Şeker (krokan için)': 12.00,
        'Antep Fıstığı': 180.00,
        'Profiterol Hamuru (ek)': 20.00,
        'Çilekli Krema': 40.00,
        'Vanilya Krema': 30.00,
        'Vanilya': 15.00,
        'Kabartma Tozu': 8.00,
        'Fondant': 25.00,
        'Gıda Boyası': 12.00,
        'Yenilebilir Figür / Çiçek': 50.00,
        'Yufka': 15.00,
        'Şerbet': 8.00,
        'Ceviz': 85.00,
        'Margarin': 45.00,
        'Kaymak': 60.00,
        'İrmik': 12.00,
        'Yogurt': 8.00,
        'Tel Kadayıf': 18.00,
        'Ekmek Kadayıfı': 20.00
    };

    return defaultPrices[materialName] || 10.00;
}

// Tüm malzemeleri getir
const getAllMaterials = async (req, res) => {
    try {
        const [materials] = await db.pool.execute(`
            SELECT malzeme_id, ad, stok_miktari, birim, COALESCE(maliyet, 0) as birim_fiyat
            FROM malzemeler
            ORDER BY ad
        `);

        // minimum_stok ekle
        const materialsWithPrices = materials.map(material => ({
            ...material,
            birim_fiyat: material.birim_fiyat || 0,
            minimum_stok: 10
        }));

        res.json({
            success: true,
            materials: materialsWithPrices
        });
    } catch (error) {
        console.error('❌ Malzeme listesi hatası:', error);
        res.status(500).json({
            success: false,
            message: 'Malzemeler alınamadı: ' + error.message
        });
    }
};

// Malzemeleri rezerve miktarlarıyla getir
const getMaterialsWithReservations = async (req, res) => {
    try {
        const [materials] = await db.pool.execute(`
            SELECT 
                m.malzeme_id,
                m.ad,
                m.stok_miktari,
                m.birim,
                m.minimum_stok,
                COALESCE(SUM(sr.rezerve_miktar), 0) as toplam_rezerve,
                (m.stok_miktari - COALESCE(SUM(sr.rezerve_miktar), 0)) as kullanilabilir_stok
            FROM malzemeler m
            LEFT JOIN stok_rezervasyonlari sr ON m.malzeme_id = sr.malzeme_id AND sr.durum = 'aktif'
            GROUP BY m.malzeme_id, m.ad, m.stok_miktari, m.birim, m.minimum_stok
            ORDER BY m.ad
        `);

        res.json({
            success: true,
            materials: materials
        });
    } catch (error) {
        console.error('❌ Rezerveli malzeme listesi hatası:', error);
        res.status(500).json({
            success: false,
            message: 'Rezerveli malzemeler alınamadı: ' + error.message
        });
    }
};

// Stok miktarını güncelle
const updateStock = async (req, res) => {
    try {
        const { malzeme_id, id, yeni_stok, stok_miktari } = req.body;
        const materialId = malzeme_id || id;
        const yeniStokMiktari = yeni_stok !== undefined ? yeni_stok : stok_miktari;

        if (!materialId || yeniStokMiktari === undefined) {
            return res.status(400).json({
                success: false,
                message: 'Malzeme ID ve yeni stok miktarı gereklidir'
            });
        }

        // Eğer birim_fiyat da gönderilmişse maliyet kolonunu güncelle
        if (req.body.birim_fiyat !== undefined) {
            const birimFiyat = parseFloat(req.body.birim_fiyat) || 0;
            await db.pool.execute(`
                UPDATE malzemeler 
                SET stok_miktari = ?, maliyet = ?
                WHERE malzeme_id = ?
            `, [yeniStokMiktari, birimFiyat, materialId]);
        } else {
            await db.pool.execute(`
                UPDATE malzemeler 
                SET stok_miktari = ?
                WHERE malzeme_id = ?
            `, [yeniStokMiktari, materialId]);
        }

        res.json({
            success: true,
            message: 'Stok başarıyla güncellendi'
        });
    } catch (error) {
        console.error('❌ Stok güncelleme hatası:', error);
        res.status(500).json({
            success: false,
            message: 'Stok güncellenemedi: ' + error.message
        });
    }
};

module.exports = {
    getAllMaterials,
    getMaterialsWithReservations,
    updateStock
};