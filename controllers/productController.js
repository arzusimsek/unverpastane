const db = require('../config/db');

// Görsel yolunu formatla - public klasöründen gelen dosyalar için /public/ prefix'i ekle
function formatImagePath(imagePath) {
    if (!imagePath) {
        return 'https://images.unsplash.com/photo-1578985545062-69929b4aae93?w=400';
    }
    
    // Eğer zaten tam URL ise (http:// veya https:// ile başlıyorsa), olduğu gibi döndür
    if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
        return imagePath;
    }
    
    // Eğer zaten '/' ile başlıyorsa (örn: /public/...), olduğu gibi döndür
    if (imagePath.startsWith('/')) {
        return imagePath;
    }
    
    // Eğer sadece dosya adı ise (örn: "cicekli-inci-pasta.jpg"), /public/ prefix'i ekle
    return `/public/${imagePath}`;
}

// Ürün varyasyonlarını boyutlar tablosu ile JOIN yaparak çek
async function getProductVariations(productId, productCategory) {
    try {
        // ID kolonlarını dinamik olarak tespit et
        const urunIdColumn = await db.detectTableIdColumn('urunler');
        const urunvaryasyonIdColumn = await db.detectTableIdColumn('urun_varyasyonlari');
        const boyutIdColumn = await db.detectTableIdColumn('boyutlar');
        
        // Varyasyonları boyutlar tablosu ile JOIN yaparak çek
        // Sorgu: SELECT v.urunvaryasyon_id, v.urun_id, v.boyut_id, v.fiyat, b.tanim AS boyut_adi
        // FROM urun_varyasyonlari v
        // JOIN boyutlar b ON v.boyut_id = b.boyut_id
        // WHERE v.urun_id = ?
        const query = `
            SELECT 
                v.${urunvaryasyonIdColumn} AS varyasyon_id,
                v.urun_id,
                v.boyut_id,
                v.fiyat,
                b.tanim AS boyut_adi
            FROM urun_varyasyonlari v
            INNER JOIN boyutlar b ON v.boyut_id = b.${boyutIdColumn}
            WHERE v.urun_id = ?
            ORDER BY v.fiyat ASC
        `;
        
        const [variationsData] = await db.pool.execute(query, [productId]);
        
        if (variationsData.length === 0) {
            return {
                variations: [],
                hasMultipleSizes: false,
                defaultPrice: 0
            };
        }
        
        // Kurabiyeler için özel kontrol - 250gr boyutunu bul veya ilk boyutu kullan
        let variations = variationsData.map(v => ({
            id: v.varyasyon_id,
            varyasyon_id: v.varyasyon_id,
            boyut_id: v.boyut_id,
            size: v.boyut_adi || null,
            boyut_adi: v.boyut_adi || null,
            price: parseFloat(v.fiyat) || 0
        }));
        
        // Kurabiyeler için özel mantık: 250gr boyutunu önceliklendir
        if (productCategory && (productCategory.toLowerCase().includes('kurabiye') || productCategory.toLowerCase().includes('cookie'))) {
            const cookieSize250 = variations.find(v => 
                v.boyut_adi && (
                    v.boyut_adi.toLowerCase().includes('250') || 
                    v.boyut_adi.toLowerCase().includes('250gr') ||
                    v.boyut_adi.toLowerCase().includes('250 gr')
                )
            );
            
            if (cookieSize250) {
                // 250gr boyutunu en başa taşı
                variations = [
                    cookieSize250,
                    ...variations.filter(v => v.varyasyon_id !== cookieSize250.varyasyon_id)
                ];
            }
        }
        
        const hasMultipleSizes = variations.length > 1;
        const defaultPrice = variations.length > 0 ? variations[0].price : 0;
        
        return {
            variations: variations,
            hasMultipleSizes: hasMultipleSizes,
            defaultPrice: defaultPrice
        };
        
    } catch (error) {
        console.warn(`⚠️ Ürün ${productId} için varyasyon çekilirken hata:`, error.message);
        return {
            variations: [],
            hasMultipleSizes: false,
            defaultPrice: 0
        };
    }
}

// Tablo ve kolon bilgilerini hazırla
async function prepareTableInfo() {
    let tableName = 'urunler';
    let categoryColumn = 'kategori';
    let productIdColumn = 'id';
    let nameColumn = null;
    let imageColumn = null;
    let descColumn = null;
    
    // Ürünler tablosunu tespit et veya varsayılan kullan
    const productTable = db.getProductTable();
    if (productTable) {
        tableName = productTable.tableName;
        categoryColumn = productTable.categoryColumn || 'kategori';
        nameColumn = productTable.nameColumn;
        imageColumn = productTable.imageColumn;
        descColumn = productTable.descColumn;
    }
    
    // Varyasyon tablosunu tespit et
    const variationTable = db.getVariationTable();
    let variationTableName = null;
    let variationProductIdColumn = null;
    let sizeColumn = null;
    let variationPriceColumn = null;
    
    if (variationTable) {
        variationTableName = variationTable.tableName;
        variationProductIdColumn = variationTable.productIdColumn;
        sizeColumn = variationTable.sizeColumn;
        variationPriceColumn = variationTable.priceColumn;
    } else {
        // Varyasyon tablosu tespit edilemediyse, yaygın isimleri kontrol et
        const possibleNames = ['varyasyonlar', 'urun_varyasyonlari', 'urun_boyutlari', 'varyations', 'product_variations'];
        const tables = await db.getTables();
        
        for (const name of possibleNames) {
            if (tables.includes(name)) {
                variationTableName = name;
                const columns = await db.getTableColumns(name);
                variationProductIdColumn = columns.find(c => 
                    ['urun_id', 'product_id', 'id'].some(k => c.name.toLowerCase().includes(k))
                )?.name;
                sizeColumn = columns.find(c => 
                    ['boyut', 'size'].some(k => c.name.toLowerCase().includes(k))
                )?.name;
                variationPriceColumn = columns.find(c => 
                    ['fiyat', 'price'].some(k => c.name.toLowerCase().includes(k))
                )?.name;
                break;
            }
        }
    }
    
    // Ürün ID kolonunu dinamik olarak tespit et (PRIMARY KEY'i gerçekten oku)
    try {
        productIdColumn = await db.detectTableIdColumn(tableName);
        console.log(`✅ ${tableName} tablosu için ID kolonu tespit edildi: ${productIdColumn}`);
        
        const [columns] = await db.pool.execute(`SHOW COLUMNS FROM ${tableName}`);
        
        if (!nameColumn) {
            nameColumn = columns.find(c => 
                ['ad', 'isim', 'name', 'urun_adi'].some(k => c.Field.toLowerCase().includes(k))
            )?.Field;
        }
        
        if (!imageColumn) {
            imageColumn = columns.find(c => 
                ['resim', 'image', 'fotograf'].some(k => c.Field.toLowerCase().includes(k))
            )?.Field;
        }
        
        if (!descColumn) {
            descColumn = columns.find(c => 
                ['aciklama', 'description'].some(k => c.Field.toLowerCase().includes(k))
            )?.Field;
        }
    } catch (error) {
        console.error('Kolon bilgileri alınırken hata:', error);
    }
    
    return {
        productTable: {
            name: tableName,
            idColumn: productIdColumn,
            categoryColumn: categoryColumn,
            nameColumn: nameColumn,
            imageColumn: imageColumn,
            descColumn: descColumn
        },
        variationTable: variationTableName ? {
            name: variationTableName,
            productIdColumn: variationProductIdColumn,
            sizeColumn: sizeColumn,
            priceColumn: variationPriceColumn
        } : null
    };
}

// Kategoriye göre ürünleri getir (varyasyonlar ile birlikte)
async function getProductsByCategory(req, res) {
    try {
        const { category } = req.query;
        const tableInfo = await prepareTableInfo();
        
        const { productTable, variationTable } = tableInfo;
        const { name: tableName, idColumn, categoryColumn, nameColumn, imageColumn, descColumn } = productTable;
        
        // Kategori filtreleme sorgusu
        let categoryFilter = '';
        let params = [];
        
        if (category && category !== 'all') {
            if (category === 'pasta' || category === 'cakes') {
                // Pastalar: kategori LIKE '%pasta%' (case-insensitive)
                categoryFilter = `WHERE LOWER(${categoryColumn}) LIKE ?`;
                params = ['%pasta%'];
            } else if (category === 'şerbetli' || category === 'serbetli') {
                // Şerbetli Tatlılar: kategori LIKE '%şerbetli%' (case-insensitive)
                categoryFilter = `WHERE LOWER(${categoryColumn}) LIKE ?`;
                params = ['%şerbetli%'];
            } else if (category === 'ekler') {
                // Ekler: kategori LIKE '%ekler%' (case-insensitive), börekler hariç
                // Ürün adında 'börek' veya 'borek' geçenleri hariç tut (LOWER ile case-insensitive)
                const nameCol = nameColumn || 'ad';
                categoryFilter = `WHERE LOWER(${categoryColumn}) LIKE ? AND LOWER(${nameCol}) NOT LIKE ? AND LOWER(${nameCol}) NOT LIKE ?`;
                params = ['%ekler%', '%börek%', '%borek%'];
            } else if (category === 'kurabiye' || category === 'kurabiyeler' || category === 'cookies') {
                // Kurabiyeler: kategori LIKE '%kurabiye%' (case-insensitive)
                categoryFilter = `WHERE LOWER(${categoryColumn}) LIKE ?`;
                params = ['%kurabiye%'];
            }
        }
        
        // Ürünleri çek
        const baseQuery = `SELECT * FROM ${tableName} ${categoryFilter}`;
        const [products] = await db.pool.execute(baseQuery, params);
        
        console.log(`✅ ${products.length} adet ürün bulundu`);
        
        // Her ürün için varyasyonları çek ve formatla
        const formattedProducts = await Promise.all(products.map(async (product) => {
            const productId = product[idColumn] || product[Object.keys(product)[0]];
            
            // Ürün temel bilgileri
            let productName = nameColumn && product[nameColumn] ? product[nameColumn] : 
                Object.keys(product).find(k => 
                    ['ad', 'isim', 'name', 'urun_adi'].some(key => k.toLowerCase().includes(key))
                ) ? product[Object.keys(product).find(k => 
                    ['ad', 'isim', 'name', 'urun_adi'].some(key => k.toLowerCase().includes(key))
                )] : 'Ürün Adı';
            
            let productImage = formatImagePath(imageColumn && product[imageColumn] ? product[imageColumn] : null);
            
            let productDesc = descColumn && product[descColumn] ? product[descColumn] : productName;
            let productCategory = product[categoryColumn] || '';
            
            // Ekler kategorisi için ek filtreleme: Börek olanları çıkar
            if (category === 'ekler') {
                const productNameLower = (productName || '').toLowerCase();
                if (productNameLower.includes('börek') || productNameLower.includes('borek')) {
                    return null; // Bu ürünü atla
                }
            }
            
            // Varyasyonları çek - boyutlar tablosu ile JOIN yaparak
            // Fiyatlar artık sadece urun_varyasyonlari tablosundan alınacak
            const variationInfo = await getProductVariations(productId, productCategory);
            const variations = variationInfo.variations;
            const hasMultipleSizes = variationInfo.hasMultipleSizes;
            const defaultPrice = variationInfo.defaultPrice;
            
            return {
                id: productId,
                name: productName,
                category: productCategory,
                image: productImage,
                description: productDesc,
                price: defaultPrice,
                variations: variations,
                hasMultipleSizes: hasMultipleSizes
            };
        })).filter(p => p !== null); // null olan ürünleri (börekler) filtrele
        
        console.log(`📦 Formatlanmış ürün sayısı: ${formattedProducts.length}`);
        
        return res.json({
            success: true,
            products: formattedProducts,
            count: formattedProducts.length
        });
        
    } catch (error) {
        console.error('❌ Ürünler getirilirken hata:', error);
        console.error('Hata detayı:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Ürünler getirilirken bir hata oluştu: ' + error.message
        });
    }
}

// Tüm ürünleri getir
async function getAllProducts(req, res) {
    try {
        const tableInfo = await prepareTableInfo();
        const { productTable } = tableInfo;
        const { name: tableName } = productTable;
        
        const query = `SELECT * FROM ${tableName}`;
        const [products] = await db.pool.execute(query);
        
        // Ürünleri formatla (varyasyonlar ile birlikte)
        const formattedProducts = await Promise.all(products.map(async (product) => {
            const productId = product[productTable.idColumn] || product[Object.keys(product)[0]];
            const productCategory = product[productTable.categoryColumn] || '';
            
            // Varyasyonları çek - boyutlar tablosu ile JOIN yaparak
            const variationInfo = await getProductVariations(productId, productCategory);
            const variations = variationInfo.variations;
            const hasMultipleSizes = variationInfo.hasMultipleSizes;
            let defaultPrice = variationInfo.defaultPrice;
            
            // Kurabiye ve Ekler için maliyet tablosundan fiyat al
            if (productCategory && (
                productCategory.toLowerCase().includes('kurabiye') || 
                productCategory.toLowerCase().includes('ekler')
            )) {
                try {
                    const [maliyetRows] = await db.pool.execute(`
                        SELECT adet_maliyeti FROM urun_maliyetleri WHERE urun_id = ?
                    `, [productId]);
                    
                    if (maliyetRows.length > 0 && maliyetRows[0].adet_maliyeti) {
                        defaultPrice = parseFloat(maliyetRows[0].adet_maliyeti);
                        console.log(`💰 ${product[productTable.nameColumn]} için maliyet fiyatı kullanıldı: ${defaultPrice}₺`);
                    }
                } catch (maliyetError) {
                    console.warn(`⚠️ Ürün ${productId} için maliyet fiyatı alınamadı:`, maliyetError.message);
                }
            }
            
            return {
                id: productId,
                name: productTable.nameColumn && product[productTable.nameColumn] ? product[productTable.nameColumn] : 'Ürün Adı',
                category: productCategory,
                image: formatImagePath(productTable.imageColumn && product[productTable.imageColumn] ? product[productTable.imageColumn] : null),
                description: productTable.descColumn && product[productTable.descColumn] ? product[productTable.descColumn] : '',
                price: defaultPrice,
                variations: variations,
                hasMultipleSizes: hasMultipleSizes
            };
        }));
        
        return res.json({
            success: true,
            products: formattedProducts,
            count: formattedProducts.length
        });
        
    } catch (error) {
        console.error('Ürünler getirilirken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Ürünler getirilirken bir hata oluştu'
        });
    }
}

// Pasta kategorilerini getir (DISTINCT kategori)
async function getCakeCategories(req, res) {
    try {
        const tableInfo = await prepareTableInfo();
        const { productTable } = tableInfo;
        const { name: tableName, categoryColumn } = productTable;
        
        // Pasta kategorilerini getir: SELECT DISTINCT kategori FROM urunler WHERE kategori LIKE '%pasta%'
        const query = `SELECT DISTINCT ${categoryColumn} AS kategori 
                       FROM ${tableName} 
                       WHERE ${categoryColumn} LIKE ? 
                       ORDER BY ${categoryColumn} ASC`;
        
        console.log('🔍 Pasta kategorileri getiriliyor...');
        console.log('📋 Sorgu:', query.replace(/\s+/g, ' ').trim());
        
        const [rows] = await db.pool.execute(query, ['%pasta%']);
        console.log(`✅ ${rows.length} adet pasta kategorisi bulundu`);
        
        const categories = rows.map(row => row.kategori || row[categoryColumn] || '').filter(cat => cat);
        
        return res.json({
            success: true,
            categories: categories,
            count: categories.length
        });
        
    } catch (error) {
        console.error('❌ Pasta kategorileri getirilirken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Pasta kategorileri getirilirken bir hata oluştu: ' + error.message,
            categories: []
        });
    }
}

// Belirli bir kategoriye göre pastaları getir
async function getCakesByCategory(req, res) {
    try {
        const { kategori_adi } = req.query;
        
        if (!kategori_adi) {
            return res.status(400).json({
                success: false,
                message: 'Kategori adı gereklidir',
                products: []
            });
        }
        
        const tableInfo = await prepareTableInfo();
        const { productTable, variationTable } = tableInfo;
        const { name: tableName, idColumn, categoryColumn, nameColumn, imageColumn, descColumn } = productTable;
        
        // Belirli kategoriye göre ürünleri çek: SELECT * FROM urunler WHERE kategori = ?
        const query = `SELECT * FROM ${tableName} WHERE ${categoryColumn} = ?`;
        const [products] = await db.pool.execute(query, [kategori_adi]);
        
        console.log(`✅ "${kategori_adi}" kategorisinde ${products.length} adet pasta bulundu`);
        
        // Her ürün için varyasyonları çek ve formatla
        const formattedProducts = await Promise.all(products.map(async (product) => {
            const productId = product[idColumn] || product[Object.keys(product)[0]];
            
            // Ürün temel bilgileri
            let productName = nameColumn && product[nameColumn] ? product[nameColumn] : 
                Object.keys(product).find(k => 
                    ['ad', 'isim', 'name', 'urun_adi'].some(key => k.toLowerCase().includes(key))
                ) ? product[Object.keys(product).find(k => 
                    ['ad', 'isim', 'name', 'urun_adi'].some(key => k.toLowerCase().includes(key))
                )] : 'Ürün Adı';
            
            let productImage = formatImagePath(imageColumn && product[imageColumn] ? product[imageColumn] : null);
            
            let productDesc = descColumn && product[descColumn] ? product[descColumn] : productName;
            let productCategory = product[categoryColumn] || '';
            
            // Varyasyonları çek - boyutlar tablosu ile JOIN yaparak
            // Fiyatlar artık sadece urun_varyasyonlari tablosundan alınacak
            const variationInfo = await getProductVariations(productId, productCategory);
            const variations = variationInfo.variations;
            const hasMultipleSizes = variationInfo.hasMultipleSizes;
            const defaultPrice = variationInfo.defaultPrice;
            
            return {
                id: productId,
                name: productName,
                category: productCategory,
                image: productImage,
                description: productDesc,
                price: defaultPrice,
                variations: variations,
                hasMultipleSizes: hasMultipleSizes
            };
        }));
        
        return res.json({
            success: true,
            products: formattedProducts,
            count: formattedProducts.length,
            category: kategori_adi
        });
        
    } catch (error) {
        console.error('❌ Pastalar getirilirken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Pastalar getirilirken bir hata oluştu: ' + error.message,
            products: []
        });
    }
}

// Ürün detay seçeneklerini getir (boyut, krema, meyve)
async function getProductDetailOptions(req, res) {
    try {
        const { productId } = req.params;
        
        if (!productId) {
            return res.status(400).json({
                success: false,
                message: 'Ürün ID gereklidir'
            });
        }
        
        console.log(`📦 Ürün ${productId} için detay seçenekleri getiriliyor...`);
        
        // ID kolonlarını dinamik olarak tespit et
        const urunIdColumn = await db.detectTableIdColumn('urunler');
        const urunvaryasyonIdColumn = await db.detectTableIdColumn('urun_varyasyonlari');
        const boyutIdColumn = await db.detectTableIdColumn('boyutlar');
        
        console.log(`🔍 Tespit edilen ID kolonları: urunIdColumn=${urunIdColumn}, urunvaryasyonIdColumn=${urunvaryasyonIdColumn}, boyutIdColumn=${boyutIdColumn}`);
        
        // Tüm pastalarda boyut ID 1, 2, 3 olan boyutları göster
        // Önce ürünün temel fiyatını al
        let basePrice = 0;
        try {
            const [productRows] = await db.pool.execute(
                `SELECT fiyat FROM urunler WHERE ${urunIdColumn} = ?`,
                [productId]
            );
            if (productRows.length > 0) {
                basePrice = parseFloat(productRows[0].fiyat) || 0;
            }
        } catch (error) {
            console.error('❌ Ürün fiyatı alınırken hata:', error);
        }
        
        // Boyut ID 1, 2, 3 olan tüm boyutları çek ve o ürün için olan fiyatları LEFT JOIN ile al
        const sizeQuery = `
            SELECT 
                b.${boyutIdColumn} AS boyut_id,
                b.tanim AS boyut_adi,
                COALESCE(v.fiyat, ?) AS fiyat,
                v.${urunvaryasyonIdColumn} AS varyasyon_id
            FROM boyutlar b
            LEFT JOIN urun_varyasyonlari v ON v.boyut_id = b.${boyutIdColumn} AND v.urun_id = ?
            WHERE b.${boyutIdColumn} IN (1, 2, 3)
            ORDER BY b.${boyutIdColumn} ASC
        `;
        console.log(`🔍 SQL sorgusu (tüm pastalar için boyut 1, 2, 3): ${sizeQuery.replace(/\s+/g, ' ')}`);
        console.log(`🔍 Parametreler: basePrice=${basePrice}, productId=${productId}`);
        const [sizeRows] = await db.pool.execute(sizeQuery, [basePrice, productId]);
        console.log(`✅ ${sizeRows.length} adet boyut bulundu:`, sizeRows);
        
        const sizes = sizeRows.map(row => ({
            boyut_adi: row.boyut_adi || 'Standart',
            fiyat: parseFloat(row.fiyat) || basePrice || 0,
            varyasyon_id: row.varyasyon_id || null,
            boyut_id: row.boyut_id
        }));
        
        const isFirst12Products = true; // Artık tüm pastalarda 3 boyut gösteriyoruz
        
        // Krema seçeneklerini çek - malzemeler tablosundan (toz içeren kremalar hariç)
        let creams = [];
        try {
            const malzemeIdColumn = await db.detectTableIdColumn('malzemeler');
            const creamQuery = `
                SELECT ${malzemeIdColumn} AS krema_id, TRIM(ad) AS ad
                FROM malzemeler
                WHERE ad LIKE '%Krema%' AND ad NOT LIKE '%toz%'
                ORDER BY ad ASC
            `;
            const [creamRows] = await db.pool.execute(creamQuery);
            creams = creamRows.map(row => ({
                id: row.krema_id,
                ad: row.ad || row.ad
            }));
            console.log(`✅ Veritabanından ${creams.length} adet krema bulundu (toz hariç):`, creams);
        } catch (error) {
            console.error('❌ Krema seçenekleri çekilirken hata:', error.message);
            creams = [];
        }
        
        // Meyve seçeneklerini çek - malzemeler tablosundan (Çilek dahil, TRIM ile)
        let fruits = [];
        try {
            const malzemeIdColumn = await db.detectTableIdColumn('malzemeler');
            const fruitQuery = `
                SELECT ${malzemeIdColumn} AS meyve_id, TRIM(ad) AS ad
                FROM malzemeler
                WHERE TRIM(ad) IN ('Çilek', 'Muz', 'Kivi', 'Ananas', 'Orman Meyveleri')
                ORDER BY ad ASC
            `;
            const [fruitRows] = await db.pool.execute(fruitQuery);
            fruits = fruitRows.map(row => ({
                id: row.meyve_id,
                ad: row.ad ? row.ad.trim() : row.ad
            })).filter(fruit => fruit.ad); // Boş değerleri filtrele
            console.log(`✅ Veritabanından ${fruits.length} adet meyve bulundu (Çilek dahil, TRIM ile):`, fruits);
        } catch (error) {
            console.error('❌ Meyve seçenekleri çekilirken hata:', error.message);
            fruits = [];
        }
        
        // "Meyve İstemiyorum" backend'den gönderilmeyecek (frontend'de otomatik ekleniyor)
        // Sadece veritabanındaki meyveler gönderilecek
        
        console.log(`✅ Ürün ${productId} için ${sizes.length} boyut, ${creams.length} krema, ${fruits.length} meyve seçeneği bulundu`);
        
        return res.json({
            success: true,
            sizes: sizes,
            creams: creams,
            fruits: fruits,
            isFirst12Products: isFirst12Products
        });
        
    } catch (error) {
        console.error('❌ Ürün detay seçenekleri getirilirken hata:', error);
        console.error('❌ Hata stack trace:', error.stack);
        return res.status(500).json({
            success: false,
            message: 'Ürün detay seçenekleri getirilirken bir hata oluştu: ' + error.message,
            error: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
}

module.exports = {
    getProductsByCategory,
    getAllProducts,
    getCakeCategories,
    getCakesByCategory,
    getProductDetailOptions
};
