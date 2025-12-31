const mysql = require('mysql2/promise');

// Veritabanı bağlantı bilgileri
const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'keskinpastane2',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

// Connection pool oluştur
const pool = mysql.createPool(dbConfig);

// Veritabanı bağlantısını test et
async function testConnection() {
    try {
        const connection = await pool.getConnection();
        console.log('✅ MySQL veritabanına başarıyla bağlanıldı!');
        connection.release();
        return true;
    } catch (error) {
        console.error('❌ Veritabanı bağlantı hatası:', error.message);
        return false;
    }
}

// Tüm tabloları listele
async function getTables() {
    try {
        const [tables] = await pool.execute('SHOW TABLES');
        const tableNames = tables.map(row => Object.values(row)[0]);
        return tableNames;
    } catch (error) {
        console.error('Tablo listesi alınırken hata:', error.message);
        return [];
    }
}

// Tablo kolonlarını getir
async function getTableColumns(tableName) {
    try {
        const [columns] = await pool.execute(`DESCRIBE ${tableName}`);
        return columns.map(col => ({
            name: col.Field,
            type: col.Type,
            null: col.Null,
            key: col.Key,
            default: col.Default,
            extra: col.Extra
        }));
    } catch (error) {
        console.error(`${tableName} tablosu kolonları alınırken hata:`, error.message);
        return [];
    }
}

// Bir tablo için ID kolonunu dinamik olarak tespit et (PRIMARY KEY'i gerçekten okuyarak)
async function detectTableIdColumn(tableName) {
    try {
        // Önce PRIMARY KEY'i gerçekten oku
        const [keys] = await pool.execute(`SHOW KEYS FROM ${tableName} WHERE Key_name = 'PRIMARY'`);
        
        if (keys.length > 0) {
            const primaryKeyColumn = keys[0].Column_name;
            console.log(`✅ ${tableName} tablosu için PRIMARY KEY tespit edildi: ${primaryKeyColumn}`);
            return primaryKeyColumn;
        }
        
        // PRIMARY KEY yoksa, kolonları kontrol et
        const columns = await getTableColumns(tableName);
        
        // PRIMARY KEY olan kolonu bul
        const primaryKeyColumn = columns.find(col => col.key === 'PRI');
        
        if (primaryKeyColumn) {
            console.log(`✅ ${tableName} tablosu için PRIMARY KEY kolonu bulundu: ${primaryKeyColumn.name}`);
            return primaryKeyColumn.name;
        }
        
        // Son çare olarak 'id' kolonunu kontrol et
        const idColumn = columns.find(col => col.name.toLowerCase() === 'id');
        if (idColumn) {
            console.log(`⚠️ ${tableName} tablosu için varsayılan 'id' kolonu kullanılıyor`);
            return idColumn.name;
        }
        
        // İlk kolonu ID olarak varsay (fallback)
        if (columns.length > 0) {
            console.warn(`⚠️ ${tableName} tablosu için ID kolonu bulunamadı, ilk kolon kullanılıyor: ${columns[0].name}`);
            return columns[0].name;
        }
        
        console.error(`❌ ${tableName} tablosunda hiç kolon bulunamadı`);
        return 'id'; // Fallback
    } catch (error) {
        console.error(`❌ ${tableName} tablosu için ID kolonu tespit edilirken hata:`, error.message);
        return 'id'; // Fallback
    }
}

// Kullanıcı tablosunu otomatik tespit et
async function detectUserTable() {
    try {
        const tables = await getTables();
        const userKeywords = ['email', 'eposta', 'sifre', 'password', 'ad', 'isim', 'soyad', 'name'];
        const adminKeywords = ['admin', 'yonetici', 'administrator'];
        
        for (const tableName of tables) {
            const columns = await getTableColumns(tableName);
            const columnNames = columns.map(col => col.name.toLowerCase());
            
            // Admin tablosu mu kontrol et
            const isAdminTable = columnNames.some(name => 
                adminKeywords.some(keyword => name.includes(keyword))
            ) && columnNames.some(name => 
                ['sifre', 'password'].some(keyword => name.includes(keyword))
            );
            
            // Eğer admin tablosu değilse, kullanıcı tablosu olabilir
            if (!isAdminTable) {
                const hasEmail = columnNames.some(name => 
                    ['email', 'eposta'].some(keyword => name.includes(keyword))
                );
                const hasPassword = columnNames.some(name => 
                    ['sifre', 'password'].some(keyword => name.includes(keyword))
                );
                const hasName = columnNames.some(name => 
                    ['ad', 'isim', 'soyad', 'name', 'ad_soyad', 'adsoyad'].some(keyword => name.includes(keyword))
                );
                
                // Kullanıcı tablosu kriterleri: email ve şifre mutlaka olmalı
                if (hasEmail && hasPassword) {
                    console.log(`✅ Kullanıcı tablosu tespit edildi: ${tableName}`);
                    return {
                        tableName: tableName,
                        columns: columns,
                        emailColumn: columns.find(col => 
                            ['email', 'eposta'].some(k => col.name.toLowerCase().includes(k))
                        )?.name,
                        usernameColumn: columns.find(col => 
                            ['kullanici_adi', 'username', 'kullaniciadi'].some(k => col.name.toLowerCase().includes(k))
                        )?.name,
                        passwordColumn: columns.find(col => 
                            ['sifre', 'password'].some(k => col.name.toLowerCase().includes(k))
                        )?.name,
                        nameColumn: columns.find(col => 
                            ['ad_soyad', 'adsoyad', 'ad', 'isim', 'name'].some(k => col.name.toLowerCase().includes(k))
                        )?.name
                    };
                }
            }
        }
        
        console.log('⚠️ Kullanıcı tablosu otomatik tespit edilemedi.');
        return null;
    } catch (error) {
        console.error('Kullanıcı tablosu tespit edilirken hata:', error.message);
        return null;
    }
}

// Admin tablosunu otomatik tespit et
async function detectAdminTable() {
    try {
        const tables = await getTables();
        const adminKeywords = ['admin', 'yonetici', 'administrator'];
        
        for (const tableName of tables) {
            const columns = await getTableColumns(tableName);
            const columnNames = columns.map(col => col.name.toLowerCase());
            
            // Admin tablosu mu kontrol et - tablo adında veya kolonlarda admin/yonetici geçmeli
            const hasAdminKeyword = columnNames.some(name => 
                adminKeywords.some(keyword => name.includes(keyword))
            ) || tableName.toLowerCase().includes('admin') || tableName.toLowerCase().includes('yonetici');
            
            // Email kolonlarını geniş algıla: email, eposta, adminMail, yonetici_eposta, admin_email vb.
            const hasEmail = columnNames.some(name => 
                ['email', 'eposta', 'adminmail', 'yonetici_eposta', 'admin_email', 'yoneticieposta'].some(keyword => name.includes(keyword))
            );
            
            // Kullanıcı adı kolonlarını algıla
            const hasUsername = columnNames.some(name => 
                ['kullanici_adi', 'username', 'kullaniciadi', 'admin_username'].some(keyword => name.includes(keyword))
            );
            
            // Şifre kolonlarını geniş algıla: sifre, parola, password, admin_sifre vb.
            const hasPassword = columnNames.some(name => 
                ['sifre', 'password', 'parola', 'admin_sifre', 'yonetici_sifre'].some(keyword => name.includes(keyword))
            );
            
            if (hasAdminKeyword && hasPassword && (hasEmail || hasUsername)) {
                console.log(`✅ Admin tablosu tespit edildi: ${tableName}`);
                
                // Email kolonunu geniş algıla
                const emailColumn = columns.find(col => {
                    const colName = col.name.toLowerCase();
                    return ['email', 'eposta', 'adminmail', 'yonetici_eposta', 'admin_email', 'yoneticieposta'].some(k => colName.includes(k));
                })?.name;
                
                // Kullanıcı adı kolonunu algıla
                const usernameColumn = columns.find(col => {
                    const colName = col.name.toLowerCase();
                    return ['kullanici_adi', 'username', 'kullaniciadi', 'admin_username'].some(k => colName.includes(k));
                })?.name;
                
                // Şifre kolonunu geniş algıla
                const passwordColumn = columns.find(col => {
                    const colName = col.name.toLowerCase();
                    return ['sifre', 'password', 'parola', 'admin_sifre', 'yonetici_sifre'].some(k => colName.includes(k));
                })?.name;
                
                const nameColumn = columns.find(col => 
                    ['ad_soyad', 'adsoyad', 'ad', 'isim', 'name'].some(k => col.name.toLowerCase().includes(k))
                )?.name;
                
                return {
                    tableName: tableName,
                    columns: columns,
                    emailColumn: emailColumn,
                    usernameColumn: usernameColumn,
                    passwordColumn: passwordColumn,
                    nameColumn: nameColumn || usernameColumn || emailColumn // Fallback olarak username veya email kullan
                };
            }
        }
        
        console.log('⚠️ Admin tablosu otomatik tespit edilemedi.');
        return null;
    } catch (error) {
        console.error('Admin tablosu tespit edilirken hata:', error.message);
        return null;
    }
}

// Ürünler tablosunu otomatik tespit et
async function detectProductTable() {
    try {
        const tables = await getTables();
        console.log(`🔍 Toplam ${tables.length} tablo bulundu:`, tables);
        
        // Önce "urunler" tablosunu direkt kontrol et
        const urunlerTable = tables.find(t => t.toLowerCase() === 'urunler');
        if (urunlerTable) {
            console.log(`✅ "urunler" tablosu bulundu, kolonlar kontrol ediliyor...`);
            const columns = await getTableColumns(urunlerTable);
            const columnNames = columns.map(col => col.name.toLowerCase());
            console.log(`📋 Kolonlar:`, columnNames);
            
            // Kategori kolonunu bul
            const categoryColumn = columns.find(col => {
                const colName = col.name.toLowerCase();
                return ['kategori', 'category'].some(k => colName === k || colName.includes(k));
            })?.name;
            
            // Ürün adı kolonunu bul
            const nameColumn = columns.find(col => {
                const colName = col.name.toLowerCase();
                return ['ad', 'isim', 'name', 'urun_adi', 'urunadi', 'baslik'].some(k => colName.includes(k));
            })?.name;
            
            // Fiyat kolonunu bul
            const priceColumn = columns.find(col => {
                const colName = col.name.toLowerCase();
                return ['fiyat', 'price', 'fiyati', 'ucret'].some(k => colName.includes(k));
            })?.name;
            
            // Resim kolonunu bul
            const imageColumn = columns.find(col => {
                const colName = col.name.toLowerCase();
                return ['resim', 'image', 'gorsel', 'foto', 'photo'].some(k => colName.includes(k));
            })?.name;
            
            // Açıklama kolonunu bul
            const descColumn = columns.find(col => {
                const colName = col.name.toLowerCase();
                return ['aciklama', 'description', 'desc', 'detay'].some(k => colName.includes(k));
            })?.name;
            
            if (categoryColumn) {
                console.log(`✅ Ürünler tablosu tespit edildi: ${urunlerTable}`);
                return {
                    tableName: urunlerTable,
                    columns: columns,
                    categoryColumn: categoryColumn,
                    nameColumn: nameColumn,
                    priceColumn: priceColumn,
                    imageColumn: imageColumn,
                    descColumn: descColumn
                };
            }
        }
        
        // Eğer "urunler" tablosu bulunamazsa, diğer tabloları kontrol et
        const productKeywords = ['urun', 'product', 'mal', 'item'];
        
        for (const tableName of tables) {
            const tableNameLower = tableName.toLowerCase();
            
            // Tablo adında ürün/product geçiyor mu kontrol et
            if (productKeywords.some(keyword => tableNameLower.includes(keyword))) {
                console.log(`🔍 Olası ürün tablosu kontrol ediliyor: ${tableName}`);
                const columns = await getTableColumns(tableName);
                const columnNames = columns.map(col => col.name.toLowerCase());
                
                // Ürün adı kolonunu algıla
                const hasName = columnNames.some(name => 
                    ['ad', 'isim', 'name', 'urun_adi', 'urunadi', 'baslik'].some(keyword => name.includes(keyword))
                );
                
                // Fiyat kolonunu algıla
                const hasPrice = columnNames.some(name => 
                    ['fiyat', 'price', 'fiyati', 'ucret'].some(keyword => name.includes(keyword))
                );
                
                // Kategori kolonunu algıla
                const hasCategory = columnNames.some(name => 
                    ['kategori', 'category', 'tur', 'tür', 'urun_turu', 'urun_türü', 'kategori_adi', 'kategoriadi'].some(keyword => name.includes(keyword))
                );
                
                if (hasName && hasPrice) {
                    console.log(`✅ Ürünler tablosu tespit edildi: ${tableName}`);
                    
                    // Kategori kolonunu bul
                    const categoryColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['kategori', 'category', 'tur', 'tür', 'urun_turu', 'urun_türü', 'kategori_adi', 'kategoriadi'].some(k => colName.includes(k));
                    })?.name;
                    
                    // Ürün adı kolonunu bul
                    const nameColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['ad', 'isim', 'name', 'urun_adi', 'urunadi', 'baslik'].some(k => colName.includes(k));
                    })?.name;
                    
                    // Fiyat kolonunu bul
                    const priceColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['fiyat', 'price', 'fiyati', 'ucret'].some(k => colName.includes(k));
                    })?.name;
                    
                    // Resim kolonunu bul
                    const imageColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['resim', 'image', 'gorsel', 'foto', 'photo'].some(k => colName.includes(k));
                    })?.name;
                    
                    // Açıklama kolonunu bul
                    const descColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['aciklama', 'description', 'desc', 'detay'].some(k => colName.includes(k));
                    })?.name;
                    
                    return {
                        tableName: tableName,
                        columns: columns,
                        categoryColumn: categoryColumn,
                        nameColumn: nameColumn,
                        priceColumn: priceColumn,
                        imageColumn: imageColumn,
                        descColumn: descColumn
                    };
                }
            }
        }
        
        console.log('⚠️ Ürünler tablosu otomatik tespit edilemedi.');
        console.log('💡 Lütfen veritabanında "urunler" tablosunun ve "kategori" kolonunun varlığını kontrol edin.');
        return null;
    } catch (error) {
        console.error('❌ Ürünler tablosu tespit edilirken hata:', error.message);
        console.error('Hata detayı:', error.stack);
        return null;
    }
}

// Varyasyonlar/Boyutlar tablosunu otomatik tespit et
async function detectVariationTable() {
    try {
        const tables = await getTables();
        const variationKeywords = ['varyasyon', 'variation', 'boyut', 'size', 'urun_boyutlari', 'urun_varyasyonlari'];
        
        console.log(`🔍 Varyasyon tablosu aranıyor...`);
        
        for (const tableName of tables) {
            const tableNameLower = tableName.toLowerCase();
            
            // Tablo adında varyasyon/boyut geçiyor mu kontrol et
            if (variationKeywords.some(keyword => tableNameLower.includes(keyword))) {
                console.log(`🔍 Olası varyasyon tablosu kontrol ediliyor: ${tableName}`);
                const columns = await getTableColumns(tableName);
                const columnNames = columns.map(col => col.name.toLowerCase());
                
                // Ürün ID kolonunu algıla
                const hasProductId = columnNames.some(name => 
                    ['urun_id', 'product_id', 'id', 'urunid', 'productid'].some(keyword => name.includes(keyword))
                );
                
                // Boyut kolonunu algıla
                const hasSize = columnNames.some(name => 
                    ['boyut', 'size', 'olcu', 'varyasyon'].some(keyword => name.includes(keyword))
                );
                
                // Fiyat kolonunu algıla
                const hasPrice = columnNames.some(name => 
                    ['fiyat', 'price', 'fiyati', 'ucret'].some(keyword => name.includes(keyword))
                );
                
                if (hasProductId && (hasSize || hasPrice)) {
                    console.log(`✅ Varyasyon tablosu tespit edildi: ${tableName}`);
                    
                    // Ürün ID kolonunu bul
                    const productIdColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['urun_id', 'product_id', 'id'].some(k => colName.includes(k));
                    })?.name;
                    
                    // Boyut kolonunu bul
                    const sizeColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['boyut', 'size', 'olcu', 'varyasyon'].some(k => colName.includes(k));
                    })?.name;
                    
                    // Fiyat kolonunu bul
                    const priceColumn = columns.find(col => {
                        const colName = col.name.toLowerCase();
                        return ['fiyat', 'price', 'fiyati', 'ucret'].some(k => colName.includes(k));
                    })?.name;
                    
                    return {
                        tableName: tableName,
                        columns: columns,
                        productIdColumn: productIdColumn,
                        sizeColumn: sizeColumn,
                        priceColumn: priceColumn
                    };
                }
            }
        }
        
        console.log('⚠️ Varyasyon tablosu otomatik tespit edilemedi.');
        return null;
    } catch (error) {
        console.error('❌ Varyasyon tablosu tespit edilirken hata:', error.message);
        return null;
    }
}

// Tablo yapılarını başlat
let userTable = null;
let adminTable = null;
let productTable = null;
let variationTable = null;

async function initializeTables() {
    await testConnection();
    userTable = await detectUserTable();
    adminTable = await detectAdminTable();
    productTable = await detectProductTable();
    variationTable = await detectVariationTable();
    
    if (userTable) {
        console.log(`📋 Kullanıcı Tablosu: ${userTable.tableName}`);
        console.log(`   - Email Kolonu: ${userTable.emailColumn}`);
        console.log(`   - Şifre Kolonu: ${userTable.passwordColumn}`);
        console.log(`   - İsim Kolonu: ${userTable.nameColumn || 'Bulunamadı'}`);
    }
    
    if (adminTable) {
        console.log(`📋 Admin Tablosu: ${adminTable.tableName}`);
        console.log(`   - Email/Kullanıcı Adı Kolonu: ${adminTable.emailColumn || adminTable.usernameColumn}`);
        console.log(`   - Şifre Kolonu: ${adminTable.passwordColumn}`);
        console.log(`   - İsim Kolonu: ${adminTable.nameColumn || 'Bulunamadı'}`);
    }
    
    if (productTable) {
        console.log(`📋 Ürünler Tablosu: ${productTable.tableName}`);
        console.log(`   - Kategori Kolonu: ${productTable.categoryColumn || 'Bulunamadı'}`);
        console.log(`   - Ürün Adı Kolonu: ${productTable.nameColumn || 'Bulunamadı'}`);
        console.log(`   - Fiyat Kolonu: ${productTable.priceColumn || 'Bulunamadı'}`);
    }
    
    if (variationTable) {
        console.log(`📋 Varyasyon Tablosu: ${variationTable.tableName}`);
        console.log(`   - Ürün ID Kolonu: ${variationTable.productIdColumn || 'Bulunamadı'}`);
        console.log(`   - Boyut Kolonu: ${variationTable.sizeColumn || 'Bulunamadı'}`);
        console.log(`   - Fiyat Kolonu: ${variationTable.priceColumn || 'Bulunamadı'}`);
    }
}

// Bir tablo için ID kolonunu dinamik olarak tespit et
async function detectTableIdColumn(tableName) {
    try {
        const columns = await getTableColumns(tableName);
        if (columns.length === 0) {
            console.warn(`⚠️ ${tableName} tablosunda kolon bulunamadı`);
            return 'id'; // Fallback
        }
        
        const columnNames = columns.map(col => col.name.toLowerCase());
        const tableNameLower = tableName.toLowerCase();
        
        // Tablo adından ID kolon adını tahmin et
        // Örnek: urunler -> urun_id, musteriler -> musteri_id, siparisler -> siparis_id
        let expectedIdColumn = null;
        
        // Tablo adını temizle (çoğul eklerini kaldır)
        const tableBase = tableNameLower.replace(/ler$|lar$|s$/, '');
        
        // Olası ID kolon isimleri (öncelik sırasına göre)
        const possibleIdColumns = [
            `${tableBase}_id`,  // urun_id, musteri_id, siparis_id
            `${tableBase}id`,   // urunid, musteriid, siparisid
            'id'                // Varsayılan olarak id
        ];
        
        // Önce beklenen ID kolonunu kontrol et
        for (const possibleId of possibleIdColumns) {
            const found = columns.find(col => col.name.toLowerCase() === possibleId);
            if (found) {
                expectedIdColumn = found.name;
                console.log(`✅ ${tableName} tablosu için ID kolonu tespit edildi: ${expectedIdColumn}`);
                return expectedIdColumn;
            }
        }
        
        // Eğer bulunamazsa, PRIMARY KEY olan kolonu bul
        const primaryKeyColumn = columns.find(col => 
            col.key === 'PRI' || col.key === 'UNI'
        );
        
        if (primaryKeyColumn) {
            console.log(`✅ ${tableName} tablosu için PRIMARY KEY kolonu bulundu: ${primaryKeyColumn.name}`);
            return primaryKeyColumn.name;
        }
        
        // Son çare olarak 'id' kolonunu kontrol et
        const idColumn = columns.find(col => col.name.toLowerCase() === 'id');
        if (idColumn) {
            console.log(`⚠️ ${tableName} tablosu için varsayılan 'id' kolonu kullanılıyor`);
            return idColumn.name;
        }
        
        // İlk kolonu ID olarak varsay (fallback)
        console.warn(`⚠️ ${tableName} tablosu için ID kolonu bulunamadı, ilk kolon kullanılıyor: ${columns[0].name}`);
        return columns[0].name;
    } catch (error) {
        console.error(`❌ ${tableName} tablosu için ID kolonu tespit edilirken hata:`, error.message);
        return 'id'; // Fallback
    }
}

module.exports = {
    pool,
    testConnection,
    getTables,
    getTableColumns,
    detectTableIdColumn,
    detectUserTable,
    detectAdminTable,
    detectProductTable,
    detectVariationTable,
    initializeTables,
    getUserTable: () => userTable,
    getAdminTable: () => adminTable,
    getProductTable: () => productTable,
    getVariationTable: () => variationTable
};

