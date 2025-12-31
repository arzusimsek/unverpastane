const db = require('../config/db');

// Tüm siparişleri getir
async function getAllOrders(req, res) {
    try {
        console.log('📋 Tüm siparişler getiriliyor...');
        
        // Detaylı SQL Query - getPendingOrders ile aynı yapı
        // Tüm tabloları JOIN et: siparisler, musteriler, siparis_detay, urunler, urun_varyasyonlari, boyutlar
        // TÜM siparişleri getir (durum filtresi yok) - yeni siparişler dahil
            const query = `
            SELECT 
                s.*, 
                m.ad, 
                m.soyad, 
                m.telefon,
                m.adres,
                m.email,
                d.*,
                u.ad as urun_ad,
                u.kategori as urun_kategori,
                uv.boyut_id,
                b.tanim as boyut_ad
            FROM siparisler s
            LEFT JOIN musteriler m ON m.musteri_id = s.musteri_id
            LEFT JOIN siparis_detay d ON d.siparis_id = s.siparis_id
            LEFT JOIN urunler u ON u.urun_id = d.urun_id
            LEFT JOIN urun_varyasyonlari uv ON uv.urunvaryasyon_id = d.varyasyon_id
            LEFT JOIN boyutlar b ON b.boyut_id = uv.boyut_id
            WHERE s.siparis_id IS NOT NULL
            ORDER BY COALESCE(s.tarih, s.siparis_id) DESC, d.id ASC
        `;
        
        console.log('🔍 SQL sorgusu çalıştırılıyor...');
        console.log('📝 SQL Query:', query);
        
        let rows = [];
        try {
            [rows] = await db.pool.execute(query);
            console.log(`✅ ${rows.length} adet sipariş satırı bulundu`);
            
            // Log first row structure for debugging
            if (rows.length > 0) {
                console.log('📦 İlk satır yapısı (tüm kolonlar):', Object.keys(rows[0]));
                console.log('📦 İlk satır örneği:', JSON.stringify(rows[0], null, 2));
            }
        } catch (sqlError) {
            console.error("------------------------------------------------");
            console.error("❌ SQL EXECUTION ERROR:", sqlError.message);
            console.error("❌ SQL Error Code:", sqlError.code);
            console.error("❌ SQL Error SQL State:", sqlError.sqlState);
            console.error("❌ SQL Error SQL Message:", sqlError.sqlMessage);
            console.error("❌ Full Error Stack:", sqlError.stack);
            console.error("------------------------------------------------");
            throw sqlError;
        }
        
        // Siparişleri grupla (bir sipariş birden fazla detay içerebilir)
        const orderMap = new Map();
        
        for (const row of rows) {
            // Safely get siparis_id - try multiple possible column names
            const siparisId = row.siparis_id || row.siparisId || row.id || null;
            
            if (!siparisId) {
                console.warn('⚠️ Sipariş ID bulunamadı, satır atlanıyor:', row);
                continue;
            }
            
            if (!orderMap.has(siparisId)) {
                // Customer bilgilerini oluştur - try multiple possible column names
                const musteriAd = row.ad || row.musteri_ad || row.name || row.ad_soyad || '';
                const musteriSoyad = row.soyad || row.musteri_soyad || row.surname || '';
                const musteriTelefon = row.telefon || row.musteri_telefon || row.phone || '';
                const musteriAdres = row.adres || row.musteri_adres || row.address || '';
                
                // Try to construct customer name from various possible fields
                let customerName = '';
                if (row.ad_soyad) {
                    customerName = row.ad_soyad;
                } else if (musteriAd && musteriSoyad) {
                    customerName = `${musteriAd} ${musteriSoyad}`.trim();
                } else if (musteriAd) {
                    customerName = musteriAd;
                } else if (row.name) {
                    customerName = row.name;
                }
                
                // Image URL - siparisler tablosundan al
                let orderImageUrl = null;
                if (row.tasarim_foto || row.image_url || row.custom_image) {
                    orderImageUrl = row.tasarim_foto || row.image_url || row.custom_image;
                    if (orderImageUrl && !orderImageUrl.startsWith('http')) {
                        orderImageUrl = `http://localhost:3002${orderImageUrl.startsWith('/') ? '' : '/'}${orderImageUrl}`;
                    }
                }
                
                orderMap.set(siparisId, {
                    siparis_id: siparisId,
                    musteri_id: row.musteri_id || row.user_id || null,
                    musteri_adi: customerName || 'Bilinmeyen Müşteri',
                    tarih: row.tarih || row.created_at || row.date || null,
                    siparis_tarihi: row.tarih || row.created_at || row.date || null,
                    teslim_tarihi: row.teslim_tarihi || row.delivery_date || null,
                    toplam_tutar: parseFloat(row.toplam_tutar || row.total || row.price || 0) || 0,
                    durum: (row.durum || row.status || 'pending').toString().trim() || 'pending',
                    aciklama: row.aciklama || row.notlar || row.description || '',
                    ozel_yazi: row.ozel_yazi || row.custom_text || '',
                    dekont_yolu: row.dekont_yolu || row.receipt_path || null,
                    image_url: orderImageUrl,
                    // Customer object for frontend
                    customer: {
                        id: row.musteri_id || row.user_id || null,
                        name: customerName || 'Bilinmeyen Müşteri',
                        phone: musteriTelefon || '',
                        address: musteriAdres || ''
                    },
                    // Products array for frontend
                    urunler: []
                });
            }
            
            const order = orderMap.get(siparisId);
            
            // Ürün detaylarını hazırla - getPendingOrders ile aynı mantık
            if (!row.urun_ad || !row.urun_id) {
                // Ürün bilgisi yoksa bu detayı atla
                continue;
            }
            
            let pastaAdi = row.urun_ad; // JOIN'den gelen ürün adı
            let boyut = row.boyut_ad || row.boyut || '';
            let kisiSayisi = 8;
            if (boyut) {
                const sizeMatch = boyut.match(/(\d+)/);
                if (sizeMatch) {
                    kisiSayisi = parseInt(sizeMatch[1]);
                }
            }
            
            // Krema ve meyve bilgilerini al
            let krema = '';
            let meyve1 = '';
            let meyve2 = '';
            
            if (row.krema) {
                try {
                    const [kremaRows] = await db.pool.execute(
                        'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                        [row.krema]
                    );
                    if (kremaRows.length > 0) {
                        krema = kremaRows[0].ad || '';
                    }
                } catch (e) {
                    console.error(`Krema bilgisi çekilirken hata: ${e.message}`);
                }
            }
            
            if (row.meyve1) {
                try {
                    const [meyveRows] = await db.pool.execute(
                        'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                        [row.meyve1]
                    );
                    if (meyveRows.length > 0) {
                        meyve1 = meyveRows[0].ad || '';
                    }
                } catch (e) {
                    console.error(`Meyve1 bilgisi çekilirken hata: ${e.message}`);
                }
            }
            
            if (row.meyve2) {
                try {
                    const [meyveRows] = await db.pool.execute(
                        'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                        [row.meyve2]
                    );
                    if (meyveRows.length > 0) {
                        meyve2 = meyveRows[0].ad || '';
                    }
                } catch (e) {
                    console.error(`Meyve2 bilgisi çekilirken hata: ${e.message}`);
                }
            }
            
            // Image URL - siparis_detay veya siparisler tablosundan al (getAllOrders için)
            let productImageUrl = null;
            if (row.tasarim_foto || row.image_url || row.custom_image) {
                productImageUrl = row.tasarim_foto || row.image_url || row.custom_image;
                // Eğer relative path ise full URL'e çevir
                if (productImageUrl && !productImageUrl.startsWith('http')) {
                    productImageUrl = `http://localhost:3002${productImageUrl.startsWith('/') ? '' : '/'}${productImageUrl}`;
                }
            }
            
            // Ürün görseli - urunler tablosunda gorsel_url kolonu yok, null bırak
            const productGorsel = null;
            
            // Eğer siparis_ekstralar tablosundan çekilmesi gerekiyorsa
            if (!krema && !meyve1 && !meyve2 && row.id) {
                try {
                    const detayId = row.id || row.detay_id || row.siparis_detay_id;
                    if (detayId) {
                        const [ekstraRows] = await db.pool.execute(
                            'SELECT malzeme_id FROM siparis_ekstralar WHERE siparis_detay_id = ?',
                            [detayId]
                        );
                        for (let i = 0; i < ekstraRows.length; i++) {
                            const malzemeId = ekstraRows[i].malzeme_id;
                            const [malzemeRows] = await db.pool.execute(
                                'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                                [malzemeId]
                            );
                            if (malzemeRows.length > 0) {
                                const malzemeAdi = malzemeRows[0].ad || '';
                                if (i === 0 && !krema) krema = malzemeAdi;
                                else if (i === 1 && !meyve1) meyve1 = malzemeAdi;
                                else if (i === 2 && !meyve2) meyve2 = malzemeAdi;
                            }
                        }
                    }
                } catch (e) {
                    console.error(`Ekstra bilgiler çekilirken hata: ${e.message}`);
                }
            }
            
            // Fiyat bilgisini al
            const fiyat = parseFloat(row.birim_fiyat || row.fiyat || 0) || 0;
            const adet = parseInt(row.adet || 1) || 1;
            
            // Ürün detayı objesi
            const urunDetayi = {
                urun_id: row.urun_id,
                urun_adi: pastaAdi,
                urun_kategori: row.urun_kategori || null,
                urun_gorsel: productGorsel,
                adet: adet,
                birim_fiyat: fiyat,
                toplam: fiyat * adet,
                boyut: boyut || '',
                kisi_sayisi: kisiSayisi,
                krema: krema || '',
                meyve1: meyve1 || '',
                meyve2: meyve2 || '',
                image_url: productImageUrl
            };
            
            // Aynı ürün zaten eklenmiş mi kontrol et
            const existingProduct = order.urunler.find(u => 
                u.urun_id === row.urun_id && 
                u.boyut === boyut &&
                u.krema === krema &&
                u.meyve1 === meyve1 &&
                u.meyve2 === meyve2
            );
            
            if (!existingProduct) {
                order.urunler.push(urunDetayi);
            }
        }
        
        const orders = Array.from(orderMap.values());
        
        // Ürün bilgisi olmayan siparişleri filtrele (veritabanında eksik veri var)
        const validOrders = orders.filter(order => {
            if (order.urunler.length === 0) {
                console.warn(`⚠️ Sipariş ${order.siparis_id} için ürün bilgisi bulunamadı, atlanıyor`);
                return false;
            }
            return true;
        });
        
        console.log(`✅ ${validOrders.length} adet sipariş formatlandı (${orders.length - validOrders.length} adet ürün bilgisi olmayan sipariş atlandı)`);
        if (validOrders.length > 0) {
            console.log(`📦 Örnek sipariş:`, JSON.stringify(validOrders[0], null, 2));
        }
        
        return res.json({
            success: true,
            orders: validOrders,
            count: validOrders.length
        });
        
    } catch (error) {
        console.error("------------------------------------------------");
        console.error("❌ CRITICAL SQL ERROR in getAllOrders:");
        console.error("❌ Error Message:", error.message);
        console.error("❌ Error Code:", error.code);
        console.error("❌ Error SQL State:", error.sqlState);
        console.error("❌ Error SQL Message:", error.sqlMessage);
        console.error("❌ Full Error Stack:", error.stack);
        console.error("❌ Error Name:", error.name);
        console.error("------------------------------------------------");
        
        return res.status(500).json({
            success: false,
            message: 'Siparişler getirilirken bir hata oluştu: ' + error.message,
            error: process.env.NODE_ENV === 'development' ? {
                message: error.message,
                code: error.code,
                sqlState: error.sqlState,
                sqlMessage: error.sqlMessage
            } : undefined
        });
    }
}

// Müşteri siparişlerini getir - YENİDEN YAZILDI
async function getCustomerOrders(req, res) {
    try {
        console.log('🔍 GET /api/orders/my-orders çağrıldı');
        console.log('   - Session ID:', req.sessionID);
        console.log('   - Session:', JSON.stringify(req.session, null, 2));
        
        // Session kontrolü
        if (!req.session || !req.session.musteriId) {
            console.error('❌ Session veya musteriId bulunamadı!');
            return res.status(401).json({
                success: false,
                message: 'Giriş yapmanız gerekiyor'
            });
        }
        
        let musteriId = req.session.musteriId;
        
        // Kesinlikle integer'a çevir
        if (typeof musteriId === 'string') {
            musteriId = parseInt(musteriId, 10);
        } else if (typeof musteriId !== 'number') {
            musteriId = Number(musteriId);
        }
        
        musteriId = Math.floor(Number(musteriId));
        
        console.log(`📋 Müşteri ${musteriId} için siparişler getiriliyor (${typeof musteriId})`);
        
        // HARDCODED SQL Query - Simple query with standard table names
        // En yeni siparişler üstte (tarih DESC)
        const simpleQuery = `
            SELECT * FROM siparisler
            WHERE musteri_id = ?
            ORDER BY COALESCE(tarih, siparis_id) DESC
        `;
        
        console.log(`🔍 SORGU ÇALIŞTIRILIYOR: musteri_id = ${musteriId}`);
        
        let simpleRows = [];
        try {
            [simpleRows] = await db.pool.execute(simpleQuery, [parseInt(musteriId, 10)]);
            console.log(`✅ Sorgu başarılı: ${simpleRows.length} adet sipariş bulundu`);
        } catch (e) {
            console.error(`❌ Sorgu hatası:`, e.message);
            console.error(`❌ Hata detayı:`, e.stack);
            return res.status(500).json({
                success: false,
                message: 'Siparişler getirilirken bir hata oluştu: ' + e.message
            });
        }
        
        if (simpleRows.length === 0) {
            console.log('⚠️ Hiç sipariş bulunamadı');
            return res.json({
                success: true,
                orders: [],
                count: 0
            });
        }
        
        console.log(`📦 ${simpleRows.length} adet sipariş bulundu`);
        
        // Siparişleri formatla
        const orders = [];
        
        for (const orderRow of simpleRows) {
            const siparisId = orderRow.siparis_id;
            
            // Bu sipariş için ürün detaylarını çek - HARDCODED table names
            const detailQuery = `
                SELECT
                    sd.siparis_detay_id as detay_id,
                    sd.urun_id,
                    sd.varyasyon_id,
                    sd.adet,
                    sd.birim_fiyat,
                    sd.fiyat,
                    sd.boyut,
                    sd.krema,
                    sd.meyve1,
                    sd.meyve2,
                    u.urun_id as urun_id_table,
                    u.ad as urun_adi
                FROM siparis_detay sd
                LEFT JOIN urunler u ON sd.urun_id = u.urun_id
                WHERE sd.siparis_id = ?
            `;
            
            let urunler = [];
            try {
                const [detailRows] = await db.pool.execute(detailQuery, [siparisId]);
                console.log(`📦 Sipariş ${siparisId} için ${detailRows.length} adet detay bulundu`);
                
                if (detailRows && detailRows.length > 0) {
                    for (const detailRow of detailRows) {
                        // Ürün adını al - eğer JOIN'den gelmediyse direkt sorgu yap
                        let urunAdi = detailRow.urun_adi;
                        console.log(`🔍 Ürün adı kontrolü: JOIN'den gelen=${urunAdi}, urun_id=${detailRow.urun_id}`);
                        
                        if (!urunAdi && detailRow.urun_id) {
                            try {
                                const [urunRows] = await db.pool.execute(
                                    `SELECT ad FROM urunler WHERE urun_id = ?`,
                                    [detailRow.urun_id]
                                );
                                if (urunRows.length > 0) {
                                    urunAdi = urunRows[0].ad;
                                    console.log(`✅ Ürün adı bulundu: ${urunAdi} (ID: ${detailRow.urun_id})`);
                                } else {
                                    console.warn(`⚠️ Ürün ID ${detailRow.urun_id} için ürün bulunamadı`);
                                }
                            } catch (e) {
                                console.error(`❌ Ürün adı alınırken hata: ${e.message}`);
                            }
                        }
                        
                        // Fiyat bilgisini al (fiyat veya birim_fiyat)
                        const fiyat = parseFloat(detailRow.fiyat) || parseFloat(detailRow.birim_fiyat) || 0;
                        
                        // Miktar bilgisini formatla - quantity_grams varsa göster
                        let miktarBilgisi = '';
                        if (detailRow.quantity_grams) {
                            miktarBilgisi = `${detailRow.quantity_grams} gram`;
                        } else if (detailRow.quantity_piece) {
                            miktarBilgisi = `${detailRow.quantity_piece} adet`;
                        }
                        
                        urunler.push({
                            urun_adi: urunAdi || 'Ürün Bilgisi Yok',
                            adet: parseInt(detailRow.adet) || 1,
                            birim_fiyat: fiyat,
                            urun_gorsel: 'https://images.unsplash.com/photo-1578985545062-69929b4aae93?w=200',
                            boyut: detailRow.boyut || '',
                            krema: detailRow.krema || null,
                            meyve1: detailRow.meyve1 || null,
                            meyve2: detailRow.meyve2 || null,
                            miktar: miktarBilgisi || null,
                            quantity_grams: detailRow.quantity_grams || null,
                            quantity_piece: detailRow.quantity_piece || null
                        });
                    }
                }
            } catch (e) {
                console.error(`❌ Detay sorgusu hatası: ${e.message}`);
                console.error(`❌ Hata detayı: ${e.stack}`);
            }
            
            // Eğer ürün yoksa varsayılan ekle
            if (urunler.length === 0) {
                console.warn(`⚠️ Sipariş ${siparisId} için ürün detayı bulunamadı`);
                urunler.push({
                    urun_adi: 'Ürün Bilgisi Yok',
                    adet: 1,
                    birim_fiyat: parseFloat(orderRow.toplam_tutar) || 0,
                    urun_gorsel: 'https://images.unsplash.com/photo-1578985545062-69929b4aae93?w=200'
                });
            }
            
            const formattedOrder = {
                siparis_id: siparisId,
                musteri_id: orderRow.musteri_id,
                siparis_tarihi: orderRow.tarih || orderRow.siparis_tarihi,
                toplam_tutar: parseFloat(orderRow.toplam_tutar) || 0,
                durum: (orderRow.durum && orderRow.durum.trim()) || 'pending',
                urunler: urunler
            };
            
            console.log(`📋 Formatlanmış sipariş:`, JSON.stringify(formattedOrder, null, 2));
            
            orders.push(formattedOrder);
        }
        
        console.log(`✅ ${orders.length} adet sipariş formatlandı`);
        console.log(`📦 Tüm siparişler:`, JSON.stringify(orders, null, 2));
        
        return res.json({
            success: true,
            orders: orders,
            count: orders.length
        });
        
    } catch (error) {
        console.error('❌ Müşteri siparişleri getirilirken hata:', error);
        console.error('❌ Hata mesajı:', error.message);
        console.error('❌ Hata detayı:', error.stack);
        console.error('❌ Session:', JSON.stringify(req.session, null, 2));
        return res.status(500).json({
            success: false,
            message: 'Siparişler getirilirken bir hata oluştu: ' + error.message
        });
    }
}

// Sipariş oluştur
async function createOrder(req, res) {
    try {
        console.log('📝 Sipariş oluşturuluyor...');
        console.log('   - Session:', JSON.stringify(req.session, null, 2));
        
        // Session kontrolü
        let musteriId = req.session.musteriId;
        
        if (!musteriId) {
            console.error('❌ musteriId bulunamadı!');
            return res.status(401).json({
                success: false,
                message: 'Giriş yapmalısınız'
            });
        }
        
        // Integer'a çevir
        if (typeof musteriId === 'string') {
            musteriId = parseInt(musteriId, 10);
        }
        musteriId = Math.floor(Number(musteriId));
        
        const { items, customer, deliveryDate, note, totalAmount, ozelYazi } = req.body;
        
        // ozelYazi frontend'den gelmiyorsa null yap
        const ozelYaziValue = ozelYazi || null;
        
        if (!items || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Sepetiniz boş'
            });
        }
        
        console.log(`📝 Müşteri ${musteriId} için ${items.length} ürünlü sipariş oluşturuluyor`);
        console.log('   - Items:', JSON.stringify(items, null, 2));
        console.log('   - Delivery Date:', deliveryDate);
        console.log('   - Note:', note);
        console.log('   - Ozel Yazi:', ozelYazi);
        console.log('   - Total Amount:', totalAmount);
        
        // 1) Siparişi oluştur - Hardcoded column names kullan
        // Sipariş tablosuna ekle - aciklama ve ozel_yazi kolonlarını kontrol etmeden direkt ekle
        // Eğer kolon yoksa MySQL hata verecek, o zaman try-catch ile yakalayacağız
        let siparisQuery = `
            INSERT INTO siparisler (musteri_id, toplam_tutar, tarih, teslim_tarihi, durum, aciklama, ozel_yazi)
            VALUES (?, ?, NOW(), ?, 'pending', ?, ?)
        `;
        let siparisParams = [musteriId, parseFloat(totalAmount) || 0, deliveryDate || null, note || null, ozelYaziValue];
        
        let siparisId;
        try {
            const [siparisResult] = await db.pool.execute(siparisQuery, siparisParams);
            siparisId = siparisResult.insertId;
            console.log(`✅ Sipariş oluşturuldu: ${siparisId}`);
        } catch (e) {
            // Eğer aciklama veya ozel_yazi kolonları yoksa, onları çıkar ve tekrar dene
            if (e.code === 'ER_BAD_FIELD_ERROR') {
                console.warn('⚠️ aciklama veya ozel_yazi kolonu bulunamadı, basit sorgu deneniyor...');
                siparisQuery = `
                    INSERT INTO siparisler (musteri_id, toplam_tutar, tarih, teslim_tarihi, durum)
                    VALUES (?, ?, NOW(), ?, 'pending')
                `;
                siparisParams = [musteriId, parseFloat(totalAmount) || 0, deliveryDate || null];
                const [siparisResult] = await db.pool.execute(siparisQuery, siparisParams);
                siparisId = siparisResult.insertId;
                console.log(`✅ Sipariş oluşturuldu (basit): ${siparisId}`);
            } else {
                throw e;
            }
        }
        
        // 2) Sipariş detaylarını ekle
        for (const item of items) {
            const varyasyonId = item.varyasyon_id || item.size_varyasyon_id || null;
            const adet = parseInt(item.adet) || 1;
            const birimFiyat = parseFloat(item.birim_fiyat) || 0;
            
            // Frontend'den gelen urun_id'yi kullan
            let urunId = (item.urun_id || item.product_id) ? parseInt(item.urun_id || item.product_id, 10) : null;
            let boyutId = null;
            let boyutAdi = item.boyut || item.size || null; // Frontend'den gelen boyut string'i
            
            // Eğer urun_id yoksa ve varyasyonId varsa, varyasyondan al - Doğru kolon adı: urunvaryasyon_id
            if (!urunId && varyasyonId) {
                try {
                    const [varyasyonRows] = await db.pool.execute(
                        `SELECT urun_id, boyut_id FROM urun_varyasyonlari WHERE urunvaryasyon_id = ?`,
                        [varyasyonId]
                    );
                    if (varyasyonRows.length > 0) {
                        urunId = varyasyonRows[0].urun_id;
                        boyutId = varyasyonRows[0].boyut_id;
                        console.log(`✅ Varyasyon ${varyasyonId} için urun_id=${urunId}, boyut_id=${boyutId}`);
                    } else {
                        console.warn(`⚠️ Varyasyon ${varyasyonId} bulunamadı`);
                    }
                } catch (e) {
                    console.error(`❌ Varyasyon sorgusu hatası: ${e.message}`);
                }
            } else if (urunId) {
                console.log(`✅ Frontend'den urun_id alındı: ${urunId}`);
            }
            
            // urun_id hala null ise hata ver
            if (!urunId || isNaN(urunId)) {
                console.error(`❌ urun_id bulunamadı! item:`, JSON.stringify(item, null, 2));
                throw new Error(`Ürün ID'si bulunamadı. Varyasyon ID: ${varyasyonId}`);
            }
            
            // Boyut adını al (eğer boyutId varsa)
            if (boyutId && !boyutAdi) {
                try {
                    const [boyutRows] = await db.pool.execute(
                        `SELECT tanim FROM boyutlar WHERE boyut_id = ?`,
                        [boyutId]
                    );
                    if (boyutRows.length > 0) {
                        boyutAdi = boyutRows[0].tanim;
                    }
                } catch (e) {
                    console.error(`❌ Boyut sorgusu hatası: ${e.message}`);
                }
            }
            
            // Krema ve meyve ID'lerini al
            const kremaId = item.krema || item.krema_id || null;
            const meyve1Id = item.meyve1 || item.meyve1_id || null;
            const meyve2Id = item.meyve2 || item.meyve2_id || null;
            
            // quantity_grams veya quantity_piece bilgisini al
            const quantityGrams = item.quantity_grams || null;
            const quantityPiece = item.quantity_piece || null;
            
            // siparis_detay tablosuna ekle - Hardcoded column names
            // Önce yeni yapıyı dene (boyut, krema, meyve1, meyve2 direkt siparis_detay'da)
            // quantity_grams ve quantity_piece kolonlarını da eklemeyi dene
            let detailQuery = `
                INSERT INTO siparis_detay (siparis_id, urun_id, boyut, fiyat, krema, meyve1, meyve2, adet, quantity_grams, quantity_piece)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;
            let detailParams = [siparisId, urunId, boyutAdi || null, birimFiyat, kremaId, meyve1Id, meyve2Id, adet, quantityGrams, quantityPiece];
            
            try {
                console.log(`📝 Sipariş detayı ekleniyor: siparis_id=${siparisId}, urun_id=${urunId}, boyut=${boyutAdi}, krema=${kremaId}, meyve1=${meyve1Id}, meyve2=${meyve2Id}, adet=${adet}, quantity_grams=${quantityGrams}, quantity_piece=${quantityPiece}`);
                const [detailResult] = await db.pool.execute(detailQuery, detailParams);
                const siparisDetayId = detailResult.insertId;
                console.log(`✅ Sipariş detayı eklendi: ${siparisDetayId}`);
            } catch (e) {
                // Eğer quantity_grams veya quantity_piece kolonları yoksa, onları çıkar ve tekrar dene
                if (e.code === 'ER_BAD_FIELD_ERROR' && (e.message.includes('quantity_grams') || e.message.includes('quantity_piece'))) {
                    console.warn('⚠️ quantity_grams/quantity_piece kolonları bulunamadı, bu alanlar olmadan deneniyor...');
                    detailQuery = `
                        INSERT INTO siparis_detay (siparis_id, urun_id, boyut, fiyat, krema, meyve1, meyve2, adet)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    `;
                    detailParams = [siparisId, urunId, boyutAdi || null, birimFiyat, kremaId, meyve1Id, meyve2Id, adet];
                    try {
                        const [detailResult] = await db.pool.execute(detailQuery, detailParams);
                        const siparisDetayId = detailResult.insertId;
                        console.log(`✅ Sipariş detayı eklendi (quantity alanları olmadan): ${siparisDetayId}`);
                    } catch (e2) {
                        // Eğer hala hata varsa, eski yapıyı dene
                        if (e2.code === 'ER_BAD_FIELD_ERROR') {
                            console.warn('⚠️ Yeni yapı kolonları bulunamadı, eski yapı deneniyor...');
                            detailQuery = `
                                INSERT INTO siparis_detay (siparis_id, urun_id, varyasyon_id, adet, birim_fiyat)
                                VALUES (?, ?, ?, ?, ?)
                            `;
                            detailParams = [siparisId, urunId, varyasyonId, adet, birimFiyat];
                            const [detailResult] = await db.pool.execute(detailQuery, detailParams);
                            const siparisDetayId = detailResult.insertId;
                            console.log(`✅ Sipariş detayı eklendi (eski yapı): ${siparisDetayId}`);
                    
                    // Eski yapı kullanılıyorsa, ekstraları siparis_ekstralar tablosuna ekle
                    if (kremaId) {
                        try {
                            await db.pool.execute(
                                'INSERT INTO siparis_ekstralar (siparis_detay_id, malzeme_id, miktar) VALUES (?, ?, 1)',
                                [siparisDetayId, kremaId]
                            );
                            console.log(`✅ Krema eklendi: malzeme_id=${kremaId}`);
                        } catch (e) {
                            console.error(`❌ Krema eklenirken hata: ${e.message}`);
                        }
                    }
                    
                    if (meyve1Id) {
                        try {
                            await db.pool.execute(
                                'INSERT INTO siparis_ekstralar (siparis_detay_id, malzeme_id, miktar) VALUES (?, ?, 1)',
                                [siparisDetayId, meyve1Id]
                            );
                            console.log(`✅ Meyve1 eklendi: malzeme_id=${meyve1Id}`);
                        } catch (e) {
                            console.error(`❌ Meyve1 eklenirken hata: ${e.message}`);
                        }
                    }
                    
                    if (meyve2Id) {
                        try {
                            await db.pool.execute(
                                'INSERT INTO siparis_ekstralar (siparis_detay_id, malzeme_id, miktar) VALUES (?, ?, 1)',
                                [siparisDetayId, meyve2Id]
                            );
                            console.log(`✅ Meyve2 eklendi: malzeme_id=${meyve2Id}`);
                        } catch (e) {
                            console.error(`❌ Meyve2 eklenirken hata: ${e.message}`);
                        }
                    }
                } else {
                    throw e; // Eğer başka bir hata varsa, onu fırlat
                }
            }
        }
        
        console.log(`✅ Sipariş ${siparisId} başarıyla oluşturuldu`);
        
        return res.json({
            success: true,
            message: 'Sipariş başarıyla oluşturuldu',
            siparisId: siparisId,
            siparis_id: siparisId
        });
    }
    } catch (error) {
        console.error('❌ Sipariş oluşturulurken hata:', error);
        console.error('❌ Hata mesajı:', error.message);
        console.error('❌ Hata detayı:', error.stack);
        console.error('❌ Request body:', JSON.stringify(req.body, null, 2));
        console.error('❌ Session:', JSON.stringify(req.session, null, 2));
        return res.status(500).json({
            success: false,
            message: 'Sipariş oluşturulurken bir hata oluştu: ' + error.message,
            error: process.env.NODE_ENV === 'development' ? error.stack : undefined
        });
    }
}

// Onay bekleyen siparişleri getir
async function getPendingOrders(req, res) {
    try {
        console.log('📋 Onay bekleyen siparişler getiriliyor...');
        
        // Hardcoded column names kullan - JOIN'lerle tüm bilgileri çek
        // DURUM kontrolünü daha esnek yap - Beklemede, beklemede, BEKLEMEDE, Onay Bekliyor vb. hepsini kabul et
        // Resim kolonu yok, kategori bilgisini ekle (placeholder image için)
        // NOT: "Hazırlanıyor", "Hazır", "Teslim Edildi", "Reddedildi" durumlarındaki siparişler GETİRİLMEZ
            const query = `
            SELECT 
                s.*, 
                m.ad, 
                m.soyad, 
                m.telefon,
                m.adres,
                m.email,
                d.*,
                u.ad as urun_ad,
                u.kategori as urun_kategori,
                uv.boyut_id,
                b.tanim as boyut_ad
            FROM siparisler s
            LEFT JOIN musteriler m ON m.musteri_id = s.musteri_id
            LEFT JOIN siparis_detay d ON d.siparis_id = s.siparis_id
            LEFT JOIN urunler u ON u.urun_id = d.urun_id
            LEFT JOIN urun_varyasyonlari uv ON uv.urunvaryasyon_id = d.varyasyon_id
            LEFT JOIN boyutlar b ON b.boyut_id = uv.boyut_id
            WHERE (LOWER(TRIM(s.durum)) = 'pending'
               OR s.durum IS NULL
               OR s.durum = ''
               OR LOWER(TRIM(s.durum)) = 'beklemede'
               OR LOWER(TRIM(s.durum)) = 'onay bekliyor')
            ORDER BY COALESCE(s.tarih, s.siparis_id) DESC, d.id ASC
        `;
        
        console.log('🔍 SQL sorgusu çalıştırılıyor...');
        const [rows] = await db.pool.execute(query);
        console.log(`✅ ${rows.length} adet bekleyen sipariş bulundu`);
        
        if (rows.length === 0) {
            return res.json([]);
        }
        
        // Siparişleri siparis_id'ye göre grupla (aynı sipariş birden fazla detay kaydı olabilir)
        const ordersMap = new Map();
        
        for (const row of rows) {
            const siparisId = row.siparis_id;
            
            // Ürün detaylarını hazırla - SADECE veritabanından gelen verileri kullan
            // Eğer ürün adı yoksa, bu sipariş detayını atla (veritabanında eksik veri var)
            if (!row.urun_ad || !row.urun_id) {
                console.warn(`⚠️ Sipariş ${siparisId} için ürün bilgisi bulunamadı (urun_id: ${row.urun_id}, urun_ad: ${row.urun_ad})`);
                // Ürün bilgisi yoksa bu detayı atla, siparişin diğer detayları varsa onlar gösterilir
                continue;
            }
            
            let pastaAdi = row.urun_ad; // SADECE veritabanından gelen değer
            let boyut = row.boyut_ad || row.boyut || '';
            let kisiSayisi = 8;
            if (boyut) {
                const sizeMatch = boyut.match(/(\d+)/);
                if (sizeMatch) {
                    kisiSayisi = parseInt(sizeMatch[1]);
                }
            }
            
            // Krema ve meyve bilgilerini al
            let krema = '';
            let meyve1 = '';
            let meyve2 = '';
            
            if (row.krema) {
                try {
                    const [kremaRows] = await db.pool.execute(
                        'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                        [row.krema]
                    );
                    if (kremaRows.length > 0) {
                        krema = kremaRows[0].ad || '';
                    }
                } catch (e) {
                    console.error(`Krema bilgisi çekilirken hata: ${e.message}`);
                }
            }
            
            if (row.meyve1) {
                try {
                    const [meyveRows] = await db.pool.execute(
                        'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                        [row.meyve1]
                    );
                    if (meyveRows.length > 0) {
                        meyve1 = meyveRows[0].ad || '';
                    }
                } catch (e) {
                    console.error(`Meyve1 bilgisi çekilirken hata: ${e.message}`);
                }
            }
            
            if (row.meyve2) {
                try {
                    const [meyveRows] = await db.pool.execute(
                        'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                        [row.meyve2]
                    );
                    if (meyveRows.length > 0) {
                        meyve2 = meyveRows[0].ad || '';
                    }
                } catch (e) {
                    console.error(`Meyve2 bilgisi çekilirken hata: ${e.message}`);
                }
            }
            
            // Eğer siparis_ekstralar tablosundan çekilmesi gerekiyorsa
            if (!krema && !meyve1 && !meyve2 && row.id) {
                try {
                    const detayId = row.id || row.detay_id || row.siparis_detay_id;
                    if (detayId) {
                        const [ekstraRows] = await db.pool.execute(
                            'SELECT malzeme_id FROM siparis_ekstralar WHERE siparis_detay_id = ?',
                            [detayId]
                        );
                        for (let i = 0; i < ekstraRows.length; i++) {
                            const malzemeId = ekstraRows[i].malzeme_id;
                            const [malzemeRows] = await db.pool.execute(
                                'SELECT ad FROM malzemeler WHERE malzeme_id = ?',
                                [malzemeId]
                            );
                            if (malzemeRows.length > 0) {
                                const malzemeAdi = malzemeRows[0].ad || '';
                                if (i === 0 && !krema) krema = malzemeAdi;
                                else if (i === 1 && !meyve1) meyve1 = malzemeAdi;
                                else if (i === 2 && !meyve2) meyve2 = malzemeAdi;
                            }
                        }
                    }
                } catch (e) {
                    console.error(`Ekstra bilgiler çekilirken hata: ${e.message}`);
                }
            }
            
            // Image URL - siparis_detay veya siparisler tablosundan al (getPendingOrders için)
            let pendingImageUrl = null;
            if (row.tasarim_foto || row.image_url || row.custom_image) {
                pendingImageUrl = row.tasarim_foto || row.image_url || row.custom_image;
                // Eğer relative path ise full URL'e çevir
                if (pendingImageUrl && !pendingImageUrl.startsWith('http')) {
                    pendingImageUrl = `http://localhost:3002${pendingImageUrl.startsWith('/') ? '' : '/'}${pendingImageUrl}`;
                }
            }
            
            // Ürün görseli - urunler tablosunda gorsel_url kolonu yok, null bırak
            const pendingGorsel = null;
            
            // Ürün detayı objesi
            const urunDetayi = {
                urun_adi: pastaAdi,
                urun_kategori: row.urun_kategori || null,
                urun_gorsel: pendingGorsel,
                boyut: boyut || '',
                kisi_sayisi: kisiSayisi,
                krema: krema || '',
                meyve1: meyve1 || '',
                meyve2: meyve2 || '',
                image_url: pendingImageUrl
            };
            
            // Eğer bu sipariş daha önce işlendiyse, sadece ürün detayını ekle
            if (ordersMap.has(siparisId)) {
                const existingOrder = ordersMap.get(siparisId);
                existingOrder.urunler.push(urunDetayi);
                continue;
            }
            
            // Teslim tarihi
            let teslimTarihi = '';
            if (row.teslim_tarihi) {
                try {
                    const date = new Date(row.teslim_tarihi);
                    teslimTarihi = date.toLocaleDateString('tr-TR');
                } catch (e) {
                    teslimTarihi = row.teslim_tarihi;
                }
            }
            
            // Dekont yolu
            const dekontYolu = row.dekont_yolu || row.dekont || null;
            
            // Açıklama / Notlar
            const aciklama = row.aciklama || row.notlar || '';
            
            // Özel yazı
            const ozelYazi = row.ozel_yazi || '';
            
            // Adres
            const adres = row.adres || row.musteri_adres || row.address || '';
            
            ordersMap.set(siparisId, {
                siparis_id: siparisId,
                musteri_adi: `${row.ad || ''} ${row.soyad || ''}`.trim() || 'Bilinmeyen Müşteri',
                telefon: row.telefon || '',
                email: row.email || '',
                adres: adres,
                siparis_tarihi: row.tarih || row.created_at || row.date || null,
                urunler: [urunDetayi],
                teslim_tarihi: teslimTarihi,
                toplam_tutar: parseFloat(row.toplam_tutar) || 0,
                dekont_yolu: dekontYolu,
                aciklama: aciklama,
                ozel_yazi: ozelYazi,
                image_url: pendingImageUrl
            });
        }
        
        // Map'ten array'e çevir
        const orders = Array.from(ordersMap.values());
        
        console.log(`✅ ${orders.length} adet bekleyen sipariş formatlandı`);
        
        return res.json(orders);
        
    } catch (error) {
        console.error('❌ Bekleyen siparişler getirilirken hata:', error);
        console.error('❌ Hata mesajı:', error.message);
        console.error('❌ Hata detayı:', error.stack);
        return res.status(500).json({
            success: false,
            message: 'Bekleyen siparişler getirilirken bir hata oluştu: ' + error.message
        });
    }
}

// Siparişi onayla ve stok düşür
async function approveOrder(req, res) {
    try {
        const siparisId = req.params.id;
        console.log(`✅ Sipariş onaylanıyor: ${siparisId}`);
        
        // Sipariş ID'sini integer'a çevir
        const siparisIdInt = parseInt(siparisId, 10);
        if (isNaN(siparisIdInt)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz sipariş ID'
            });
        }
        
        // Önce siparişin var olup olmadığını ve durumunu kontrol et
        const [checkRows] = await db.pool.execute(
            'SELECT durum FROM siparisler WHERE siparis_id = ?',
            [siparisIdInt]
        );
        
        if (checkRows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Sipariş bulunamadı'
            });
        }
        
        const currentStatus = (checkRows[0].durum || '').toString().trim();
        console.log(`📋 Mevcut durum: ${currentStatus}`);
        
        // ID kolonlarını dinamik olarak tespit et
        // 1) Sipariş durumunu "preparing" yap (onaylandıktan sonra hazırlanma aşamasına geçer) - HARDCODED table names
        console.log(`🔄 UPDATE sorgusu çalıştırılıyor: siparis_id=${siparisIdInt}, durum='preparing'`);
        const updateOrderQuery = `
            UPDATE siparisler 
            SET durum = 'preparing' 
            WHERE siparis_id = ?
        `;
        
        let updateResult;
        try {
            [updateResult] = await db.pool.execute(updateOrderQuery, [siparisIdInt]);
            console.log(`📊 UPDATE sonucu: affectedRows=${updateResult.affectedRows}, changedRows=${updateResult.changedRows || 'N/A'}`);
        } catch (updateError) {
            console.error(`❌ UPDATE sorgusu hatası:`, updateError);
            console.error(`   - Hata mesajı: ${updateError.message}`);
            console.error(`   - SQL State: ${updateError.sqlState}`);
            console.error(`   - Error Code: ${updateError.code}`);
            return res.status(500).json({
                success: false,
                message: `Sipariş durumu güncellenirken hata: ${updateError.message}`
            });
        }
        
        // Güncelleme başarılı mı kontrol et
        if (updateResult.affectedRows === 0) {
            console.error(`❌ Sipariş ${siparisIdInt} güncellenemedi. affectedRows: ${updateResult.affectedRows}`);
            console.error(`   - Sipariş ID doğru mu kontrol ediliyor...`);
            
            // Siparişin gerçekten var olup olmadığını kontrol et
            const [checkExists] = await db.pool.execute(
                'SELECT siparis_id, durum FROM siparisler WHERE siparis_id = ?',
                [siparisIdInt]
            );
            if (checkExists.length > 0) {
                console.error(`   - Sipariş bulundu ama güncellenemedi. Mevcut durum: "${checkExists[0].durum}"`);
            } else {
                console.error(`   - Sipariş bulunamadı!`);
            }
            
            return res.status(500).json({
                success: false,
                message: 'Sipariş durumu güncellenemedi (affectedRows: 0)'
            });
        }
        
        // Güncellemeyi doğrula - case-insensitive kontrol (UPDATE'den hemen sonra)
        console.log(`🔍 Güncelleme doğrulanıyor...`);
        const [verifyRows] = await db.pool.execute(
            'SELECT durum FROM siparisler WHERE siparis_id = ?',
            [siparisIdInt]
        );
        
        if (verifyRows.length === 0) {
            console.error(`❌ Sipariş ${siparisIdInt} doğrulama sorgusunda bulunamadı`);
            return res.status(500).json({
                success: false,
                message: 'Sipariş doğrulama sorgusunda bulunamadı'
            });
        }
        
        const updatedStatus = (verifyRows[0].durum || '').toString().trim();
        console.log(`📋 Güncellenmiş durum: "${updatedStatus}" (uzunluk: ${updatedStatus.length})`);
        console.log(`📋 Durum byte değerleri:`, Array.from(updatedStatus).map(c => c.charCodeAt(0)));
        
        // Case-insensitive kontrol
        const normalizedStatus = updatedStatus.toLowerCase().trim();
        const expectedStatus = 'preparing';
        
        console.log(`🔍 Normalize edilmiş durum: "${normalizedStatus}"`);
        console.log(`🔍 Beklenen durum: "${expectedStatus}"`);
        
        if (normalizedStatus !== expectedStatus) {
            console.error(`❌ Sipariş ${siparisIdInt} durumu beklenen değil!`);
            console.error(`   - Ham durum: "${updatedStatus}"`);
            console.error(`   - Normalize edilmiş: "${normalizedStatus}"`);
            console.error(`   - Beklenen: "${expectedStatus}"`);
            
            // Veritabanındaki tüm durum değerlerini kontrol et
            const [allStatusRows] = await db.pool.execute(
                'SELECT DISTINCT durum FROM siparisler WHERE durum IS NOT NULL LIMIT 10'
            );
            console.log(`📋 Veritabanındaki mevcut durum değerleri:`, allStatusRows.map(r => r.durum));
            
            // UPDATE sorgusunu tekrar çalıştırmayı dene (belki ilk seferinde çalışmadı)
            console.log(`🔄 UPDATE sorgusu tekrar deneniyor...`);
            try {
                const [retryResult] = await db.pool.execute(updateOrderQuery, [siparisIdInt]);
                console.log(`📊 Retry sonucu: affectedRows=${retryResult.affectedRows}`);
                
                // Tekrar kontrol et
                const [retryVerifyRows] = await db.pool.execute(
                    'SELECT durum FROM siparisler WHERE siparis_id = ?',
                    [siparisIdInt]
                );
                if (retryVerifyRows.length > 0) {
                    const retryStatus = (retryVerifyRows[0].durum || '').toString().trim();
                    console.log(`📋 Retry sonrası durum: "${retryStatus}"`);
                    if (retryStatus.toLowerCase().trim() === expectedStatus) {
                        console.log(`✅ Retry başarılı!`);
                        // Devam et, başarılı say
                    } else {
                        return res.status(500).json({
                            success: false,
                            message: `Sipariş durumu güncellenemedi. Mevcut durum: "${retryStatus}"`
                        });
                    }
                }
            } catch (retryError) {
                console.error(`❌ Retry hatası:`, retryError);
                return res.status(500).json({
                    success: false,
                    message: `Sipariş durumu beklenen değil. Mevcut durum: "${updatedStatus}"`
                });
            }
        }
        
        console.log(`✅ Sipariş ${siparisIdInt} durumu başarıyla "preparing" olarak güncellendi ve doğrulandı`);

        // 2) Sipariş detaylarını ve reçete bilgilerini al - HARDCODED table names
        // NOT: siparis_detay tablosunda primary key 'id' (siparis_detay_id değil)
        const detailQuery = `
            SELECT
                sd.id as detay_id,
                sd.urun_id,
                sd.varyasyon_id,
                sd.adet as siparis_adet,
                sd.boyut,
                sd.krema,
                sd.meyve1,
                sd.meyve2
            FROM siparis_detay sd
            WHERE sd.siparis_id = ?
        `;
        
        const [detailRows] = await db.pool.execute(detailQuery, [siparisIdInt]);
        
        // 3) Reçete tablosunu bul
        const tables = await db.getTables();
        let recipeTableName = null;
        const recipeKeywords = ['recete', 'recipe', 'urun_malzeme', 'urunmalzeme'];
        for (const tableName of tables) {
            const tableNameLower = tableName.toLowerCase();
            if (recipeKeywords.some(keyword => tableNameLower.includes(keyword))) {
                recipeTableName = tableName;
                break;
            }
        }
        
        if (!recipeTableName) {
            console.warn('⚠️ Reçete tablosu bulunamadı. Stok düşürme atlanıyor.');
            // Reçete tablosu yoksa bile sipariş onaylanmış sayılır, final doğrulama yap
            const [finalCheckRows] = await db.pool.execute(
                'SELECT durum FROM siparisler WHERE siparis_id = ?',
                [siparisIdInt]
            );
            
            if (finalCheckRows.length > 0) {
                const finalStatus = (finalCheckRows[0].durum || '').toString().trim();
                console.log(`✅ Final durum kontrolü (reçete yok): ${finalStatus}`);
                
                // Case-insensitive kontrol
                if (finalStatus.toLowerCase() === 'preparing') {
                    console.log(`✅ Sipariş ${siparisIdInt} başarıyla onaylandı (reçete tablosu bulunamadığı için stok düşürülmedi)`);
                    return res.json({
                        success: true,
                        message: "Order approved",
                        newStatus: "preparing",
                        siparisId: siparisIdInt,
                        durum: finalStatus
                    });
                } else {
                    console.error(`❌ Sipariş ${siparisIdInt} durumu beklenen değil. Mevcut durum: ${finalStatus}`);
                    return res.status(500).json({
                        success: false,
                        message: `Sipariş durumu beklenen değil. Mevcut durum: ${finalStatus}`
                    });
                }
            } else {
                console.error(`❌ Sipariş ${siparisIdInt} final kontrolünde bulunamadı`);
                return res.status(500).json({
                    success: false,
                    message: 'Sipariş final kontrolünde bulunamadı'
                });
            }
        }
        
        // 4) Her sipariş detayı için reçete malzemelerini al ve stok düşür
        // NOT: Stok düşürme başarısız olsa bile sipariş onaylanmış sayılır
        let stockUpdateErrors = [];
        try {
            for (const detailRow of detailRows) {
                const varyasyonId = detailRow.varyasyon_id;
                const siparisAdet = parseInt(detailRow.siparis_adet) || 1;
                const boyut = detailRow.boyut || null;
                const kremaId = detailRow.krema || null;
                const meyve1Id = detailRow.meyve1 || null;
                const meyve2Id = detailRow.meyve2 || null;
                
                // Boyut çarpanını hesapla (varsayılan: 1, küçük: 0.5, orta: 1, büyük: 1.5)
                let boyutCarpani = 1;
                if (boyut) {
                    const boyutLower = boyut.toLowerCase();
                    if (boyutLower.includes('küçük') || boyutLower.includes('small') || boyutLower.includes('4')) {
                        boyutCarpani = 0.5;
                    } else if (boyutLower.includes('orta') || boyutLower.includes('medium') || boyutLower.includes('8')) {
                        boyutCarpani = 1;
                    } else if (boyutLower.includes('büyük') || boyutLower.includes('large') || boyutLower.includes('12') || boyutLower.includes('50')) {
                        boyutCarpani = 1.5;
                    }
                }
                
                // Reçete kolonlarını tespit et
                const recipeColumns = await db.getTableColumns(recipeTableName);
                const varyasyonIdColumn = recipeColumns.find(col => 
                    ['varyasyon_id', 'varyasyonid', 'variation_id'].some(k => col.name.toLowerCase().includes(k))
                )?.name;
                const urunIdColumnRecipe = recipeColumns.find(col => 
                    ['urun_id', 'urunid', 'product_id'].some(k => col.name.toLowerCase().includes(k))
                )?.name;
                const malzemeIdColumnRecipe = recipeColumns.find(col => 
                    ['malzeme_id', 'malzemeid', 'material_id'].some(k => col.name.toLowerCase().includes(k))
                )?.name;
                const miktarColumn = recipeColumns.find(col => 
                    ['miktar', 'amount', 'quantity', 'malzeme_miktari'].some(k => col.name.toLowerCase().includes(k))
                )?.name;
                
                // Reçete malzemelerini çek - önce varyasyon_id, yoksa urun_id ile
                let recipeRows = [];
                if (varyasyonId && varyasyonIdColumn && malzemeIdColumnRecipe && miktarColumn) {
                    // Varyasyon ID ile reçete çek
                    const recipeQuery = `
                        SELECT ${malzemeIdColumnRecipe} as malzeme_id, ${miktarColumn} as miktar
                        FROM ${recipeTableName}
                        WHERE ${varyasyonIdColumn} = ?
                    `;
                    [recipeRows] = await db.pool.execute(recipeQuery, [varyasyonId]);
                } else if (detailRow.urun_id && urunIdColumnRecipe && malzemeIdColumnRecipe && miktarColumn) {
                    // Ürün ID ile reçete çek
                    const recipeQuery = `
                        SELECT ${malzemeIdColumnRecipe} as malzeme_id, ${miktarColumn} as miktar
                        FROM ${recipeTableName}
                        WHERE ${urunIdColumnRecipe} = ?
                    `;
                    [recipeRows] = await db.pool.execute(recipeQuery, [detailRow.urun_id]);
                }
                
                // Her malzeme için stok düşür (boyut çarpanı ile)
                if (recipeRows.length > 0 && malzemeIdColumnRecipe && miktarColumn) {
                    for (const recipeRow of recipeRows) {
                        const malzemeId = recipeRow.malzeme_id;
                        const miktar = parseFloat(recipeRow.miktar) || 0;
                        const toplamMiktar = miktar * siparisAdet * boyutCarpani;
                        
                        // Stok tablosundan miktarı düş
                        const updateStockQuery = `
                            UPDATE malzemeler 
                            SET stok_miktari = stok_miktari - ? 
                            WHERE malzeme_id = ?
                        `;
                        
                        try {
                            await db.pool.execute(updateStockQuery, [toplamMiktar, malzemeId]);
                            console.log(`✅ Reçete malzemesi ${malzemeId} için ${toplamMiktar} birim stok düşürüldü (boyut çarpanı: ${boyutCarpani})`);
                        } catch (e) {
                            console.error(`❌ Malzeme ${malzemeId} stok düşürülürken hata: ${e.message}`);
                        }
                    }
                }
                
                // 5) Krema stok düşür
                if (kremaId) {
                    try {
                        const updateStockQuery = `
                            UPDATE malzemeler 
                            SET stok_miktari = stok_miktari - ? 
                            WHERE malzeme_id = ?
                        `;
                        // Krema için varsayılan miktar: 1 birim (veya boyut çarpanına göre)
                        const kremaMiktar = 1 * siparisAdet * boyutCarpani;
                        await db.pool.execute(updateStockQuery, [kremaMiktar, kremaId]);
                        console.log(`✅ Krema ${kremaId} için ${kremaMiktar} birim stok düşürüldü`);
                    } catch (e) {
                        console.error(`❌ Krema ${kremaId} stok düşürülürken hata: ${e.message}`);
                    }
                }
                
                // 6) Meyve1 stok düşür
                if (meyve1Id) {
                    try {
                        const updateStockQuery = `
                            UPDATE malzemeler 
                            SET stok_miktari = stok_miktari - ? 
                            WHERE malzeme_id = ?
                        `;
                        // Meyve için varsayılan miktar: 0.5 birim (veya boyut çarpanına göre)
                        const meyveMiktar = 0.5 * siparisAdet * boyutCarpani;
                        await db.pool.execute(updateStockQuery, [meyveMiktar, meyve1Id]);
                        console.log(`✅ Meyve1 ${meyve1Id} için ${meyveMiktar} birim stok düşürüldü`);
                    } catch (e) {
                        console.error(`❌ Meyve1 ${meyve1Id} stok düşürülürken hata: ${e.message}`);
                    }
                }
                
                // 7) Meyve2 stok düşür
                if (meyve2Id) {
                    try {
                        const updateStockQuery = `
                            UPDATE malzemeler 
                            SET stok_miktari = stok_miktari - ? 
                            WHERE malzeme_id = ?
                        `;
                        // Meyve için varsayılan miktar: 0.5 birim (veya boyut çarpanına göre)
                        const meyveMiktar = 0.5 * siparisAdet * boyutCarpani;
                        await db.pool.execute(updateStockQuery, [meyveMiktar, meyve2Id]);
                        console.log(`✅ Meyve2 ${meyve2Id} için ${meyveMiktar} birim stok düşürüldü`);
                    } catch (e) {
                        console.error(`❌ Meyve2 ${meyve2Id} stok düşürülürken hata: ${e.message}`);
                    }
                }
                
                // Eğer siparis_ekstralar tablosundan çekilmesi gerekiyorsa (eski yapı)
                if (!kremaId && !meyve1Id && !meyve2Id) {
                    try {
                        const detayId = detailRow.detay_id;
                        if (detayId) {
                            const [ekstraRows] = await db.pool.execute(
                                'SELECT malzeme_id FROM siparis_ekstralar WHERE siparis_detay_id = ?',
                                [detayId]
                            );
                            for (const ekstraRow of ekstraRows) {
                                const malzemeId = ekstraRow.malzeme_id;
                                const ekstraMiktar = 1 * siparisAdet * boyutCarpani;
                                const updateStockQuery = `
                                    UPDATE malzemeler 
                                    SET stok_miktari = stok_miktari - ? 
                                    WHERE malzeme_id = ?
                                `;
                                await db.pool.execute(updateStockQuery, [ekstraMiktar, malzemeId]);
                                console.log(`✅ Ekstra malzeme ${malzemeId} için ${ekstraMiktar} birim stok düşürüldü`);
                            }
                        }
                    } catch (e) {
                        console.error(`❌ Ekstra malzemeler stok düşürülürken hata: ${e.message}`);
                    }
                }
            }
        } catch (stockError) {
            // Stok düşürme hatası olsa bile sipariş onaylanmış sayılır
            console.error(`⚠️ Stok düşürme sırasında hata oluştu: ${stockError.message}`);
            console.error(`   - Hata detayı: ${stockError.stack}`);
            stockUpdateErrors.push(stockError.message);
            // Devam et, sipariş durumu zaten güncellendi
        }
        
        // Final doğrulama - sipariş durumunu tekrar kontrol et
        const [finalCheckRows] = await db.pool.execute(
            'SELECT durum FROM siparisler WHERE siparis_id = ?',
            [siparisIdInt]
        );
        
        if (finalCheckRows.length > 0) {
            const finalStatus = (finalCheckRows[0].durum || '').toString().trim();
            console.log(`✅ Final durum kontrolü: ${finalStatus}`);
            
            // Case-insensitive kontrol
            if (finalStatus.toLowerCase() === 'preparing') {
                console.log(`✅ Sipariş ${siparisIdInt} başarıyla onaylandı ve "preparing" durumuna geçti`);
                const message = stockUpdateErrors.length > 0 
                    ? `Sipariş başarıyla onaylandı (stok düşürme sırasında bazı hatalar oluştu: ${stockUpdateErrors.join(', ')})`
                    : 'Sipariş başarıyla onaylandı ve stoklar düşürüldü';
                return res.json({
                    success: true,
                    message: "Order approved",
                    newStatus: "preparing",
                    siparisId: siparisIdInt,
                    durum: finalStatus,
                    stockErrors: stockUpdateErrors.length > 0 ? stockUpdateErrors : undefined
                });
            } else {
                console.error(`❌ Sipariş ${siparisIdInt} durumu beklenen değil. Mevcut durum: ${finalStatus}`);
                return res.status(500).json({
                    success: false,
                    message: `Sipariş durumu beklenen değil. Mevcut durum: ${finalStatus}`
                });
            }
        } else {
            console.error(`❌ Sipariş ${siparisIdInt} final kontrolünde bulunamadı`);
            return res.status(500).json({
                success: false,
                message: 'Sipariş final kontrolünde bulunamadı'
            });
        }
        
    } catch (error) {
        console.error('❌ Sipariş onaylanırken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Sipariş onaylanırken bir hata oluştu: ' + error.message
        });
    }
}

// Siparişi reddet
async function rejectOrder(req, res) {
    try {
        const siparisId = req.params.id;
        console.log(`❌ Sipariş reddediliyor: ${siparisId}`);
        
        // ID kolonlarını dinamik olarak tespit et
        // Hardcoded column name kullan
        // Sipariş ID'sini integer'a çevir
        const siparisIdInt = parseInt(siparisId, 10);
        if (isNaN(siparisIdInt)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz sipariş ID'
            });
        }
        
        // Sipariş durumunu "cancelled" yap (stok düşürme yok)
        const updateOrderQuery = `
            UPDATE siparisler 
            SET durum = 'cancelled' 
            WHERE siparis_id = ?
        `;
        
        await db.pool.execute(updateOrderQuery, [siparisIdInt]);
        
        console.log(`✅ Sipariş ${siparisIdInt} başarıyla reddedildi (stok düşürülmedi)`);
        
        return res.json({
            success: true,
            message: 'Order rejected',
            newStatus: 'cancelled'
        });
        
    } catch (error) {
        console.error('❌ Sipariş reddedilirken hata:', error);
        console.error('❌ Hata mesajı:', error.message);
        console.error('❌ Hata detayı:', error.stack);
        return res.status(500).json({
            success: false,
            message: 'Sipariş reddedilirken bir hata oluştu: ' + error.message
        });
    }
}

// Sipariş durumunu "Hazır" olarak güncelle
async function markOrderAsReady(req, res) {
    try {
        const { id } = req.params;
        const siparisId = parseInt(id);
        
        if (!siparisId || isNaN(siparisId)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz sipariş ID'
            });
        }
        
        console.log(`✅ Sipariş hazır olarak işaretleniyor: ${siparisId}`);
        
        const updateOrderQuery = `
            UPDATE siparisler 
            SET durum = 'Hazır' 
            WHERE siparis_id = ?
        `;
        
        await db.pool.execute(updateOrderQuery, [siparisId]);
        
        console.log(`✅ Sipariş ${siparisId} başarıyla hazır olarak işaretlendi`);
        
        return res.json({
            success: true,
            message: 'Sipariş hazır olarak işaretlendi'
        });
        
    } catch (error) {
        console.error('❌ Sipariş hazır olarak işaretlenirken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Sipariş durumu güncellenirken bir hata oluştu: ' + error.message
        });
    }
}

// Sipariş durumunu "Teslim Edildi" olarak güncelle
async function markOrderAsDelivered(req, res) {
    try {
        const { id } = req.params;
        const siparisId = parseInt(id);
        
        if (!siparisId || isNaN(siparisId)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz sipariş ID'
            });
        }
        
        console.log(`✅ Sipariş teslim edildi olarak işaretleniyor: ${siparisId}`);
        
        const updateOrderQuery = `
            UPDATE siparisler 
            SET durum = 'Teslim Edildi' 
            WHERE siparis_id = ?
        `;
        
        await db.pool.execute(updateOrderQuery, [siparisId]);
        
        console.log(`✅ Sipariş ${siparisId} başarıyla teslim edildi olarak işaretlendi`);
        
        return res.json({
            success: true,
            message: 'Sipariş teslim edildi olarak işaretlendi'
        });
        
    } catch (error) {
        console.error('❌ Sipariş teslim edildi olarak işaretlenirken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Sipariş durumu güncellenirken bir hata oluştu: ' + error.message
        });
    }
}

// Sipariş rezervasyonlarını getir
async function getOrderReservations(req, res) {
    try {
        const { id } = req.params;
        
        const [reservations] = await db.pool.execute(`
            SELECT 
                sr.*,
                m.ad as malzeme_adi,
                m.birim
            FROM stok_rezervasyonlari sr
            JOIN malzemeler m ON sr.malzeme_id = m.malzeme_id
            WHERE sr.siparis_id = ?
            ORDER BY m.ad
        `, [id]);
        
        res.json({
            success: true,
            reservations: reservations
        });
    } catch (error) {
        console.error('❌ Sipariş rezervasyonları hatası:', error);
        res.status(500).json({
            success: false,
            message: 'Rezervasyonlar alınamadı: ' + error.message
        });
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
