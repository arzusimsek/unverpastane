const db = require('../config/db');

// Basit sipariş oluşturma fonksiyonu - syntax hatası olmadan
async function createOrder(req, res) {
    try {
        console.log('📝 Sipariş oluşturuluyor...');

        const { urun_id, toplam_tutar } = req.body;
        const musteriId = req.session.musteriId;

        if (!musteriId) {
            return res.status(401).json({
                success: false,
                message: 'Giriş yapmanız gerekiyor'
            });
        }

        if (!urun_id || !toplam_tutar) {
            return res.status(400).json({
                success: false,
                message: 'Ürün ID ve toplam tutar gereklidir'
            });
        }

        // Basit sipariş kaydı
        const [siparisResult] = await db.pool.execute(
            'INSERT INTO siparisler (musteri_id, toplam_tutar, durum) VALUES (?, ?, ?)',
            [musteriId, toplam_tutar, 'Yeni Siparis']
        );

        const siparisId = siparisResult.insertId;

        // Basit sipariş detayı
        await db.pool.execute(
            'INSERT INTO siparis_detay (siparis_id, urun_id, adet, birim_fiyat) VALUES (?, ?, ?, ?)',
            [siparisId, urun_id, 1, toplam_tutar]
        );

        console.log(`✅ Sipariş ${siparisId} başarıyla oluşturuldu`);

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
                console.log(`\n📦 STOK REZERVASYON DETAYI (Sipariş ${siparisId}):`);
                console.log(`   Toplam ${rezervasyonDetay.length} malzeme rezerve edildi:\n`);
                rezervasyonDetay.forEach(rez => {
                    console.log(`   ✓ ${rez.malzeme_adi}: ${rez.rezerve_miktar} ${rez.birim} rezerve edildi`);
                    console.log(`     (Mevcut stok: ${rez.mevcut_stok} ${rez.birim})`);
                });
                console.log(`\n   ⚠️ NOT: Malzemeler henüz stoktan düşürülmedi.`);
                console.log(`   Sipariş 'Hazir' durumuna geçtiğinde stoktan düşürülecek.\n`);
            }
        } catch (e) {
            console.error(`❌ Rezervasyon detay kontrolü hatası:`, e.message);
        }

        return res.json({
            success: true,
            message: 'Sipariş başarıyla oluşturuldu',
            siparisId: siparisId,
            siparis_id: siparisId
        });

    } catch (error) {
        console.error('❌ Sipariş oluşturulurken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Sipariş oluşturulurken bir hata oluştu: ' + error.message
        });
    }
}

// Diğer fonksiyonlar - basit versiyonlar
async function getAllOrders(req, res) {
    try {
        console.log('🔍 Tüm siparişler getiriliyor (admin için)...');

        // Siparişleri ve müşteri bilgilerini JOIN ile çek
        const [siparisRows] = await db.pool.execute(`
            SELECT 
                s.siparis_id,
                s.musteri_id,
                s.toplam_tutar,
                s.durum,
                s.tarih as siparis_tarihi,
                s.teslim_tarihi,
                s.aciklama,
                s.ozel_yazi,
                s.odeme_yontemi,
                s.odeme_durumu,
                s.islem_no,
                s.dekont_yolu,
                m.ad as musteri_adi,
                m.telefon,
                m.adres
            FROM siparisler s
            LEFT JOIN musteriler m ON s.musteri_id = m.musteri_id
            ORDER BY s.siparis_id DESC
        `);

        console.log(`✅ ${siparisRows.length} adet sipariş bulundu`);

        // Her sipariş için detayları çek
        const ordersWithDetails = [];

        for (const siparis of siparisRows) {
            // Sipariş detaylarını çek - varyasyon_id ve birim_fiyat dahil
            // Hata yönetimi ile güvenli sorgu
            let detayRows = [];
            try {
                // Önce temel detayları çek (JOIN olmadan)
                const [detayRowsResult] = await db.pool.execute(`
                    SELECT 
                        sd.*,
                        u.ad as urun_adi,
                        u.kategori,
                        u.fotograf_yolu,
                        uv.fiyat as varyasyon_fiyat,
                        b.tanim as boyut_adi
                    FROM siparis_detay sd
                    LEFT JOIN urunler u ON sd.urun_id = u.urun_id
                    LEFT JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.urunvaryasyon_id
                    LEFT JOIN boyutlar b ON sd.boyut_id = b.boyut_id
                    WHERE sd.siparis_id = ?
                `, [siparis.siparis_id]);

                detayRows = detayRowsResult;
            } catch (error) {
                console.error(`❌ Sipariş detayları çekilirken hata (siparis_id: ${siparis.siparis_id}):`, error.message);
                if (error.sql) {
                    console.error('❌ SQL sorgusu:', error.sql);
                }
                // Hata olsa bile devam et, boş detay listesi ile
                detayRows = [];
            }

            // Krema ve meyve isimlerini çek
            const urunlerWithDetails = [];
            for (const detay of detayRows) {
                let krema_adi = null;
                let meyve1_adi = null;
                let meyve2_adi = null;

                // Krema adını çek
                if (detay.krema) {
                    try {
                        const [kremaRows] = await db.pool.execute(
                            'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                            [detay.krema]
                        );
                        if (kremaRows.length > 0) {
                            krema_adi = kremaRows[0].ad;
                        }
                    } catch (e) {
                        console.error(`Krema bilgisi alınamadı: ${e.message}`);
                    }
                }

                // Meyve1 adını çek
                if (detay.meyve1) {
                    try {
                        const [meyveRows] = await db.pool.execute(
                            'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                            [detay.meyve1]
                        );
                        if (meyveRows.length > 0) {
                            meyve1_adi = meyveRows[0].ad;
                        }
                    } catch (e) {
                        console.error(`Meyve1 bilgisi alınamadı: ${e.message}`);
                    }
                }

                // Meyve2 adını çek
                if (detay.meyve2) {
                    try {
                        const [meyveRows] = await db.pool.execute(
                            'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                            [detay.meyve2]
                        );
                        if (meyveRows.length > 0) {
                            meyve2_adi = meyveRows[0].ad;
                        }
                    } catch (e) {
                        console.error(`Meyve2 bilgisi alınamadı: ${e.message}`);
                    }
                }

                // Fiyat belirleme: önce birim_fiyat, sonra varyasyon_fiyat, son olarak varsayılan
                let finalFiyat = detay.birim_fiyat || 0;
                if (!finalFiyat || finalFiyat === 0) {
                    finalFiyat = detay.varyasyon_fiyat || 0;
                }
                if (!finalFiyat || finalFiyat === 0) {
                    // Eğer hala fiyat yoksa, ürünün en düşük varyasyon fiyatını al
                    try {
                        const [minFiyatRows] = await db.pool.execute(
                            'SELECT MIN(fiyat) as min_fiyat FROM urun_varyasyonlari WHERE urun_id = ?',
                            [detay.urun_id]
                        );
                        if (minFiyatRows.length > 0 && minFiyatRows[0].min_fiyat) {
                            finalFiyat = minFiyatRows[0].min_fiyat;
                        }
                    } catch (e) {
                        console.error(`Fiyat bilgisi alınamadı (urun_id: ${detay.urun_id}): ${e.message}`);
                    }
                }

                // Toplam fiyat hesapla
                const toplam = (finalFiyat || 0) * (detay.adet || 1);

                urunlerWithDetails.push({
                    ...detay,
                    krema: krema_adi || detay.krema,
                    meyve1: meyve1_adi || detay.meyve1,
                    meyve2: meyve2_adi || detay.meyve2,
                    birim_fiyat: finalFiyat || 0,
                    toplam: toplam,
                    urun_gorsel: detay.fotograf_yolu || 'https://images.unsplash.com/photo-1578985545062-69929b4aae93?w=200',
                    quantity_grams: detay.miktar_gram,
                    quantity_piece: detay.adet_miktari,
                    boyut: detay.boyut_adi || detay.boyut // Frontend 'boyut' bekliyor, 'boyut_adi' back-end'den geliyor
                });
            }

            // Müşteri bilgilerini customer objesi olarak ekle
            const customer = {
                id: siparis.musteri_id,
                name: siparis.musteri_adi || 'Bilinmeyen Müşteri',
                phone: siparis.telefon || '',
                address: siparis.adres || ''
            };

            ordersWithDetails.push({
                ...siparis,
                customer: customer,
                urunler: urunlerWithDetails
            });
        }

        console.log(`✅ ${ordersWithDetails.length} adet sipariş detaylarıyla birlikte hazırlandı`);

        return res.json({
            success: true,
            orders: ordersWithDetails
        });

    } catch (error) {
        console.error('❌ Siparişler getirilirken hata:', error);
        console.error('❌ Hata detayı:', error.message);
        console.error('❌ Stack trace:', error.stack);
        if (error.sql) {
            console.error('❌ SQL sorgusu:', error.sql);
        }
        if (error.sqlMessage) {
            console.error('❌ SQL hata mesajı:', error.sqlMessage);
        }
        return res.status(500).json({
            success: false,
            message: 'Siparişler yüklenirken bir hata oluştu: ' + error.message
        });
    }
}

async function getCustomerOrders(req, res) {
    try {
        console.log('🔍 Session kontrolü yapılıyor...');
        console.log('   - Session ID:', req.sessionID);
        console.log('   - Session data:', JSON.stringify(req.session, null, 2));

        const musteriId = req.session ? req.session.musteriId : null;
        console.log('   - musteriId:', musteriId, typeof musteriId);

        if (!musteriId) {
            console.log('❌ musteriId bulunamadı! Session:', req.session);
            return res.status(401).json({ success: false, message: 'Giriş yapmanız gerekiyor' });
        }

        console.log(`🔍 Müşteri ${musteriId} için siparişler getiriliyor...`);

        // Siparişleri ve detaylarını JOIN ile çek
        const [siparisRows] = await db.pool.execute(`
            SELECT 
                s.siparis_id,
                s.musteri_id,
                s.toplam_tutar,
                s.durum,
                s.tarih as siparis_tarihi,
                s.teslim_tarihi,
                s.aciklama,
                s.ozel_yazi,
                s.odeme_yontemi,
                s.odeme_durumu,
                s.islem_no,
                m.ad as musteri_adi,
                m.telefon,
                m.adres
            FROM siparisler s
            LEFT JOIN musteriler m ON s.musteri_id = m.musteri_id
            WHERE s.musteri_id = ?
            ORDER BY s.siparis_id DESC
        `, [musteriId]);

        console.log(`✅ ${siparisRows.length} adet sipariş bulundu`);

        // Her sipariş için detayları çek
        const ordersWithDetails = [];

        for (const siparis of siparisRows) {
            // Sipariş detaylarını çek - varyasyon_id ve birim_fiyat dahil
            const [detayRows] = await db.pool.execute(`
                SELECT 
                    sd.*,
                    u.ad as urun_adi,
                    u.kategori,
                    u.fotograf_yolu,
                    uv.fiyat as varyasyon_fiyat,
                    b.tanim as boyut_adi
                FROM siparis_detay sd
                LEFT JOIN urunler u ON sd.urun_id = u.urun_id
                LEFT JOIN urun_varyasyonlari uv ON sd.varyasyon_id = uv.urunvaryasyon_id
                LEFT JOIN boyutlar b ON sd.boyut_id = b.boyut_id
                WHERE sd.siparis_id = ?
            `, [siparis.siparis_id]);

            // Krema ve meyve isimlerini çek
            const urunlerWithDetails = [];
            for (const detay of detayRows) {
                let krema_adi = null;
                let meyve1_adi = null;
                let meyve2_adi = null;

                // Krema adını çek
                if (detay.krema) {
                    try {
                        const [kremaRows] = await db.pool.execute(
                            'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                            [detay.krema]
                        );
                        if (kremaRows.length > 0) {
                            krema_adi = kremaRows[0].ad;
                        }
                    } catch (e) {
                        console.error(`Krema bilgisi alınamadı: ${e.message}`);
                    }
                }

                // Meyve1 adını çek
                if (detay.meyve1) {
                    try {
                        const [meyveRows] = await db.pool.execute(
                            'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                            [detay.meyve1]
                        );
                        if (meyveRows.length > 0) {
                            meyve1_adi = meyveRows[0].ad;
                        }
                    } catch (e) {
                        console.error(`Meyve1 bilgisi alınamadı: ${e.message}`);
                    }
                }

                // Meyve2 adını çek
                if (detay.meyve2) {
                    try {
                        const [meyveRows] = await db.pool.execute(
                            'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                            [detay.meyve2]
                        );
                        if (meyveRows.length > 0) {
                            meyve2_adi = meyveRows[0].ad;
                        }
                    } catch (e) {
                        console.error(`Meyve2 bilgisi alınamadı: ${e.message}`);
                    }
                }

                // Fiyat belirleme: önce birim_fiyat, sonra varyasyon_fiyat, son olarak varsayılan
                let finalFiyat = detay.birim_fiyat || 0;
                if (!finalFiyat || finalFiyat === 0) {
                    finalFiyat = detay.varyasyon_fiyat || 0;
                }
                if (!finalFiyat || finalFiyat === 0) {
                    // Eğer hala fiyat yoksa, ürünün en düşük varyasyon fiyatını al
                    try {
                        const [minFiyatRows] = await db.pool.execute(
                            'SELECT MIN(fiyat) as min_fiyat FROM urun_varyasyonlari WHERE urun_id = ?',
                            [detay.urun_id]
                        );
                        if (minFiyatRows.length > 0 && minFiyatRows[0].min_fiyat) {
                            finalFiyat = minFiyatRows[0].min_fiyat;
                        }
                    } catch (e) {
                        console.error(`Fiyat bilgisi alınamadı (urun_id: ${detay.urun_id}): ${e.message}`);
                    }
                }

                // Toplam fiyat hesapla
                const toplam = (finalFiyat || 0) * (detay.adet || 1);

                urunlerWithDetails.push({
                    ...detay,
                    krema: krema_adi || detay.krema,
                    meyve1: meyve1_adi || detay.meyve1,
                    meyve2: meyve2_adi || detay.meyve2,
                    birim_fiyat: finalFiyat || 0,
                    toplam: toplam,
                    urun_gorsel: detay.fotograf_yolu || 'https://images.unsplash.com/photo-1578985545062-69929b4aae93?w=200',
                    quantity_grams: detay.miktar_gram,
                    quantity_piece: detay.adet_miktari
                });
            }

            ordersWithDetails.push({
                ...siparis,
                urunler: urunlerWithDetails
            });
        }

        console.log(`✅ ${ordersWithDetails.length} adet sipariş detaylarıyla birlikte hazırlandı`);

        return res.json({
            success: true,
            orders: ordersWithDetails
        });

    } catch (error) {
        console.error('❌ Müşteri siparişleri getirilirken hata:', error);
        console.error('❌ Hata detayı:', error.message);
        if (error.sql) {
            console.error('❌ SQL sorgusu:', error.sql);
        }
        if (error.sqlMessage) {
            console.error('❌ SQL hata mesajı:', error.sqlMessage);
        }
        return res.status(500).json({
            success: false,
            message: 'Siparişler yüklenirken bir hata oluştu: ' + error.message
        });
    }
}

async function getPendingOrders(req, res) {
    try {
        const [rows] = await db.pool.execute("SELECT * FROM siparisler WHERE durum IN ('Yeni Siparis', 'Beklemede') ORDER BY siparis_id DESC");
        return res.json({ success: true, orders: rows });
    } catch (error) {
        console.error('❌ Bekleyen siparişler getirilirken hata:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
}

async function approveOrder(req, res) {
    let connection;
    try {
        const { id } = req.params;
        console.log(`\n📋 Sipariş ${id} onaylanıyor...`);

        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        // 0. Önce Sipariş Durumunu Kontrol Et (Mükerrer onayı önle)
        const [orderStatus] = await connection.execute('SELECT durum FROM siparisler WHERE siparis_id = ?', [id]);
        if (orderStatus.length === 0) {
            throw new Error('Sipariş bulunamadı');
        }
        if (orderStatus[0].durum !== 'Yeni Siparis' && orderStatus[0].durum !== 'Beklemede') {
            throw new Error(`Bu sipariş zaten işlem görmüş (Durum: ${orderStatus[0].durum}). Tekrar onaylanamaz.`);
        }

        // 1. Sipariş detaylarını çek
        const [items] = await connection.execute('SELECT * FROM siparis_detay WHERE siparis_id = ?', [id]);

        if (items.length === 0) {
            throw new Error('Sipariş detayları bulunamadı');
        }

        console.log(`   - ${items.length} kalem ürün işleniyor...`);

        // 2. Her ürün için malzemeleri rezerve et
        for (const item of items) {

            if (!item.varyasyon_id) {
                console.warn(`⚠️ Ürün varyasyon ID eksik, stok işlemi atlanıyor. (Sipariş: ${id}, Ürün: ${item.urun_id})`);
                continue;
                // Veya hata fırlatılabilir: throw new Error(`Ürün varyasyonu bulunamadı: ${item.urun_adi || item.urun_id}`);
                // Ancak eski siparişleri bozmamak için loglayıp geçiyoruz.
            }

            // Reçeteyi çek
            const [ingredients] = await connection.execute('SELECT * FROM receteler WHERE varyasyon_id = ?', [item.varyasyon_id]);

            for (const ing of ingredients) {
                // Miktarı hesapla (Reçete * Adet)
                const amount = parseFloat(ing.miktar) * parseInt(item.adet || 1);

                // ÖNCE Stok kontrolü yap (Eksiye düşmeyi engelle)
                const [stockCheck] = await connection.execute('SELECT stok_miktari, ad FROM malzemeler WHERE malzeme_id = ?', [ing.malzeme_id]);
                if (stockCheck.length === 0) continue; // Malzeme silinmişse geç

                const currentStock = parseFloat(stockCheck[0].stok_miktari);
                const materialName = stockCheck[0].ad;

                if (currentStock < amount) {
                    throw new Error(`Yetersiz Stok: ${materialName} (Mevcut: ${currentStock}, Gerekli: ${amount})`);
                }

                // Malzemeler tablosunu güncelle: ARTIK BURADA STOK DÜŞMÜYORUZ
                // Stok düşme işlemi "Sipariş Hazırlandığında" yapılacak.
                // Sadece kontrol yeterliydi.
                // await connection.execute(...) - SİLİNDİ

                // Rezervasyon tablosuna ekle
                await connection.execute(`
                    INSERT INTO stok_rezervasyonlari (siparis_id, malzeme_id, rezerve_miktar, durum) 
                    VALUES (?, ?, ?, 'aktif')
                `, [id, ing.malzeme_id, amount]);
            }

            // ---------------------------------------------------------
            // 2.5. Ekstra Malzemeler (Krema, Meyve1, Meyve2) Kontrolü
            // ---------------------------------------------------------
            const extraMaterials = [];
            if (item.krema) extraMaterials.push(item.krema);
            if (item.meyve1) extraMaterials.push(item.meyve1);
            if (item.meyve2) extraMaterials.push(item.meyve2);

            for (const matId of extraMaterials) {
                try {
                    // Malzeme bilgilerini çek (Stok ve Birim)
                    const [matInfo] = await connection.execute(
                        'SELECT stok_miktari, ad, birim FROM malzemeler WHERE malzeme_id = ?',
                        [matId]
                    );

                    if (matInfo.length === 0) continue;

                    const material = matInfo[0];
                    let deductionAmount = 0;

                    // Miktar belirleme mantığı (Varsayılan)
                    const unit = material.birim ? material.birim.toLowerCase() : '';
                    if (unit === 'kg' || unit === 'lt' || unit === 'l' || unit === 'litre') {
                        deductionAmount = 0.300; // 300 gr/ml (kg bazında)
                    } else if (unit === 'gr' || unit === 'ml' || unit === 'g' || unit === 'gram') {
                        deductionAmount = 300; // 300 gr/ml (gram bazında)
                    } else {
                        deductionAmount = 1; // Adet ise 1 tane
                    }

                    // Adet ile çarp
                    deductionAmount = deductionAmount * parseInt(item.adet || 1);

                    // Stok Kontrolü
                    if (parseFloat(material.stok_miktari) < deductionAmount) {
                        console.warn(`⚠️ Ekstra malzeme stoğu yetersiz: ${material.ad}`);
                    }

                    // Rezervasyon Ekle
                    await connection.execute(`
                        INSERT INTO stok_rezervasyonlari (siparis_id, malzeme_id, rezerve_miktar, durum) 
                        VALUES (?, ?, ?, 'aktif')
                    `, [id, matId, deductionAmount]);

                } catch (innerErr) {
                    console.error(`⚠️ Ekstra malzeme işlem hatası (MatID: ${matId}):`, innerErr.message);
                    // Ana döngüye devam et (Sipariş iptal edilmesin)
                }
            }
        }

        // 3. Durumu güncelle
        await connection.execute(
            "UPDATE siparisler SET durum = ? WHERE siparis_id = ?",
            ['Hazırlanıyor', id]
        );

        await connection.commit();
        console.log(`✅ Sipariş ${id} onaylandı ve stoklar rezerve edildi.\n`);
        return res.json({ success: true, message: 'Sipariş onaylandı ve stoklar rezerve edildi' });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('❌ Sipariş onaylanırken hata:', error);
        return res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) connection.release();
    }
}

async function rejectOrder(req, res) {
    let connection;
    try {
        const { id } = req.params;
        console.log(`\n🚫 Sipariş ${id} reddediliyor...`);

        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        // 1. Aktif rezervasyonları çek (Varsa iade et)
        const [reservations] = await connection.execute('SELECT * FROM stok_rezervasyonlari WHERE siparis_id = ?', [id]);

        if (reservations.length > 0) {
            console.log(`   - ${reservations.length} rezervasyon iade ediliyor...`);
            for (const res of reservations) {
                // Stokları geri yükle (rezerve miktarını güncelleme çünkü sütun yok)
                await connection.execute(`
                    UPDATE malzemeler 
                    SET stok_miktari = stok_miktari + ? 
                    WHERE malzeme_id = ?
                 `, [res.rezerve_miktar, res.malzeme_id]);

                // Rezervasyon kaydını güncelle (Silme yerine)
                await connection.execute(`
                    UPDATE stok_rezervasyonlari 
                    SET durum = 'iptal' 
                    WHERE rezervasyon_id = ?
                `, [res.rezervasyon_id]);
            }
        }

        // 2. Durumu güncelle
        await connection.execute("UPDATE siparisler SET durum = 'Iptal Edildi' WHERE siparis_id = ?", [id]);

        await connection.commit();
        console.log(`✅ Sipariş ${id} iptal edildi.\n`);
        return res.json({ success: true, message: 'Sipariş iptal edildi ve stoklar iade edildi' });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('❌ Sipariş reddedilirken hata:', error);
        return res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) connection.release();
    }
}

async function markOrderAsReady(req, res) {
    let connection;
    try {
        const { id } = req.params;
        console.log(`\n🔄 Sipariş ${id} 'Hazir' durumuna geçiriliyor...`);

        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        // 1. Aktif rezervasyonları çek
        const [reservations] = await connection.execute(
            'SELECT * FROM stok_rezervasyonlari WHERE siparis_id = ?',
            [id]
        );

        console.log(`   - ${reservations.length} rezervasyon kaydı işleniyor...`);

        // 2. Her rezervasyon için stoktan rezerve miktarını düş
        for (const res of reservations) {
            // ÖNCE ANA STOKTAN DÜŞ (Sipariş hazırlandığı için ürün kullanldı)
            await connection.execute(`
                UPDATE malzemeler 
                SET stok_miktari = stok_miktari - ? 
                WHERE malzeme_id = ?
            `, [res.rezerve_miktar, res.malzeme_id]);

            // Rezerve miktarını manuel olarak düş (Eğer kolon varsa)
            try {
                await connection.execute(`
                    UPDATE malzemeler 
                    SET rezerve_miktar = rezerve_miktar - ? 
                    WHERE malzeme_id = ?
                `, [res.rezerve_miktar, res.malzeme_id]);
            } catch (err) {
                // Kolon yoksa veya hata olursa yoksay, sadece logla
                console.warn(`⚠️ Rezerve miktar güncellenemedi (Malzeme: ${res.malzeme_id}):`, err.message);
            }

            // Rezervasyon kaydını güncelle ('kullanildi' olarak işaretle)
            await connection.execute(
                "UPDATE stok_rezervasyonlari SET durum = 'kullanildi' WHERE rezervasyon_id = ?",
                [res.rezervasyon_id]
            );
        }

        // 3. Durumu güncelle
        await connection.execute("UPDATE siparisler SET durum = 'Hazir' WHERE siparis_id = ?", [id]);

        await connection.commit();
        console.log(`✅ Sipariş ${id} hazırlandı, rezervasyonlar düşüldü.\n`);
        return res.json({ success: true, message: 'Sipariş hazırlandı' });

    } catch (error) {
        if (connection) await connection.rollback();
        console.error('❌ Sipariş hazırlanırken hata:', error);
        return res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) connection.release();
    }
}

async function markOrderAsDelivered(req, res) {
    let connection;
    try {
        const { id } = req.params;
        console.log(`\n🚚 Sipariş ${id} teslim ediliyor...`);

        connection = await db.pool.getConnection();
        await connection.beginTransaction();

        // 0. Sıralama Kontrolü (Hazır aşamasının atlanmasını engelle)
        const [check] = await connection.execute('SELECT durum FROM siparisler WHERE siparis_id = ?', [id]);
        if (check.length === 0) {
            throw new Error('Sipariş bulunamadı');
        }
        const currentStatus = check[0].durum;

        // Eğer zaten teslim edildiyse işlem yapma
        if (currentStatus === 'Teslim Edildi') {
            await connection.rollback();
            return res.json({ success: true, message: 'Sipariş zaten teslim edilmiş.' });
        }

        // Eğer 'Hazir' değilse hata fırlat (Burası atlamayı engeller)
        if (currentStatus !== 'Hazir' && currentStatus !== 'Hazır') {
            throw new Error(`Sıralama Hatası: Sipariş önce 'Hazırlandı' olarak işaretlenmelidir. (Şu anki durum: ${currentStatus})`);
        }

        // 1. Önce varsa kalan rezervasyonları temizle (Güvenlik önlemi olarak kalsın)
        // await connection.execute('DELETE FROM stok_rezervasyonlari WHERE siparis_id = ?', [id]);
        // DEĞİŞTİRİLDİ: Geçmişi korumak için silmiyoruz. Zaten 'Hazir' aşamasında 'kullanildi' yapılmış olmalı.
        // Güvenlik için 'aktif' olanları 'kullanildi' yapalım (olur da atlanmışsa)
        await connection.execute(
            "UPDATE stok_rezervasyonlari SET durum = 'kullanildi' WHERE siparis_id = ? AND durum = 'aktif'",
            [id]
        );

        // 2. Durumu güncelle
        await connection.execute("UPDATE siparisler SET durum = 'Teslim Edildi' WHERE siparis_id = ?", [id]);

        await connection.commit();
        console.log(`✅ Sipariş ${id} teslim edildi ve kalıntı rezervasyonlar temizlendi.\n`);
        return res.json({ success: true, message: 'Sipariş teslim edildi olarak işaretlendi' });
    } catch (error) {
        if (connection) await connection.rollback();
        console.error('❌ Sipariş teslim edildi olarak işaretlenirken hata:', error);
        return res.status(500).json({ success: false, message: error.message });
    } finally {
        if (connection) connection.release();
    }
}

async function getOrderReservations(req, res) {
    try {
        const { id } = req.params;

        // 1. Önce veritabanındaki mevcut rezervasyonları çek
        const [reservations] = await db.pool.execute(`
            SELECT 
                sr.*,
                m.ad as malzeme_adi,
                m.birim
            FROM stok_rezervasyonlari sr
            LEFT JOIN malzemeler m ON sr.malzeme_id = m.malzeme_id
            WHERE sr.siparis_id = ?
        `, [id]);

        // Eğer rezervasyon kaydı varsa bunları döndür
        if (reservations.length > 0) {
            return res.json({ success: true, reservations: reservations });
        }

        // 2. Eğer rezervasyon kaydı YOKSA (silinmişse veya eski siparişse)
        // Reçetelerden teorik hesaplama yap (FALLBACK)
        console.log(`ℹ️ Sipariş ${id} için rezervasyon kaydı bulunamadı, reçeteden hesaplanıyor...`);

        // Sipariş durumunu ve detaylarını çek
        const [orderResult] = await db.pool.execute('SELECT durum FROM siparisler WHERE siparis_id = ?', [id]);
        if (orderResult.length === 0) {
            return res.json({ success: true, reservations: [] });
        }

        const orderStatus = orderResult[0].durum;
        // Duruma göre sanal statü belirle
        let virtualStatus = 'aktif';
        if (orderStatus === 'Teslim Edildi' || orderStatus === 'Hazir' || orderStatus === 'Hazır' || orderStatus === 'Hazırlanıyor') {
            virtualStatus = 'kullanildi'; // Geçmiş sipariş olduğu için kullanıldı varsayıyoruz
        } else if (orderStatus === 'Iptal Edildi' || orderStatus === 'İptal') {
            virtualStatus = 'iptal';
        }

        // Sipariş kalemlerini çek
        const [items] = await db.pool.execute('SELECT * FROM siparis_detay WHERE siparis_id = ?', [id]);

        const calculatedReservations = [];

        for (const item of items) {
            // Ana ürün malzemeleri (Recetelerden)
            if (item.varyasyon_id) {
                const [recipe] = await db.pool.execute(`
                    SELECT r.malzeme_id, r.miktar, m.ad as malzeme_adi, m.birim 
                    FROM receteler r
                    JOIN malzemeler m ON r.malzeme_id = m.malzeme_id
                    WHERE r.varyasyon_id = ?
                `, [item.varyasyon_id]);

                for (const ing of recipe) {
                    calculatedReservations.push({
                        rezervasyon_id: 'sanal-' + Math.random().toString(36).substr(2, 9), // Sanal ID
                        siparis_id: id,
                        malzeme_id: ing.malzeme_id,
                        malzeme_adi: ing.malzeme_adi,
                        rezerve_miktar: (parseFloat(ing.miktar) * item.adet).toFixed(2),
                        birim: ing.birim,
                        durum: virtualStatus,
                        is_virtual: true // Frontend'de belirtmek istenirse diye
                    });
                }
            }

            // Ekstra malzemeler (Krema, Meyve)
            const extras = [];
            if (item.krema) extras.push(item.krema);
            if (item.meyve1) extras.push(item.meyve1);
            if (item.meyve2) extras.push(item.meyve2);

            for (const extraId of extras) {
                const [mat] = await db.pool.execute('SELECT ad, birim FROM malzemeler WHERE malzeme_id = ?', [extraId]);
                if (mat.length > 0) {
                    // Varsayılan miktar
                    let amount = 1;
                    const unit = mat[0].birim ? mat[0].birim.toLowerCase() : '';

                    // Kg/Lt için 0.300 (300gr)
                    if (unit === 'kg' || unit === 'lt' || unit === 'l' || unit === 'litre') {
                        amount = 0.300;
                    }
                    // Gram/Mililitre için 300 (300gr)
                    else if (unit === 'gr' || unit === 'ml' || unit === 'gram' || unit === 'mililitre' || unit === 'g') {
                        amount = 300;
                    }
                    // Adet için 1

                    calculatedReservations.push({
                        rezervasyon_id: 'sanal-' + Math.random().toString(36).substr(2, 9),
                        siparis_id: id,
                        malzeme_id: extraId,
                        malzeme_adi: mat[0].ad,
                        rezerve_miktar: (amount * item.adet).toFixed(2),
                        birim: mat[0].birim,
                        durum: virtualStatus,
                        is_virtual: true
                    });
                }
            }
        }

        return res.json({ success: true, reservations: calculatedReservations });

    } catch (error) {
        console.error('❌ Sipariş rezervasyonları hatası:', error);
        return res.status(500).json({ success: false, message: error.message });
    }
}

module.exports = {
    getAllOrders,
    getCustomerOrders,
    createOrder,
    getPendingOrders,
    approveOrder,
    rejectOrder,
    markOrderAsReady,
    markOrderAsDelivered,
    getOrderReservations
};