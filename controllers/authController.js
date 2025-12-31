const db = require('../config/db');
const bcrypt = require('bcrypt'); // Sadece admin login için gerekli

// Login işlemi
async function login(req, res) {
    try {
        const { email, password } = req.body;
        
        console.log('🔐 Giriş denemesi alındı:');
        console.log(`   Email/Kullanıcı Adı: ${email}`);
        console.log(`   Şifre uzunluğu: ${password ? password.length : 0}`);
        console.log(`   Session ID: ${req.sessionID}`);
        
        // Frontend'den gelen "email" aslında kullanıcı adı veya email olabilir
        // Müşteri için email, admin için kullanıcı adı kullanılacak
        
        if (!email || !password) {
            console.log('❌ Eksik bilgi');
            return res.status(400).json({
                success: false,
                message: 'E-posta/kullanıcı adı ve şifre gereklidir'
            });
        }
        
        // 🔷 1) İLK OLARAK MUSTERILER TABLOSUNU KONTROL ET
        try {
            // Doğru login sorgusu: email ve sifre ile kontrol (kullanıcının istediği şekilde)
            const query = `SELECT * FROM musteriler WHERE email = ? AND sifre = ? LIMIT 1`;
            const [users] = await db.pool.execute(query, [email, password]);
            
            if (users && users.length > 0) {
                const user = users[0];
                
                // Kullanıcı bulundu ve şifre eşleşti (WHERE clause'da zaten kontrol edildi)
                // Başarılı giriş - Session'a musteri_id kaydet
                // musteri_id'yi kesinlikle integer olarak kaydet
                req.session.musteriId = parseInt(user.musteri_id, 10) || Number(user.musteri_id) || user.musteri_id;
                req.session.role = 'musteri';
                req.session.musteriAd = user.ad || '';
                req.session.userEmail = user.email;
                req.session.userName = (user.ad || '') + ' ' + (user.soyad || '');
                
                console.log(`   - Session'a kaydedilen musteriId: ${req.session.musteriId} (${typeof req.session.musteriId})`);
                
                // Session'ı kaydet ve response'u içeride gönder (async işlem için)
                req.session.save((err) => {
                    if (err) {
                        console.error('❌ Session kaydedilirken hata:', err);
                        return res.status(500).json({
                            success: false,
                            message: 'Session kaydedilirken hata oluştu'
                        });
                    }
                    
                    console.log(`✅ Müşteri girişi başarılı!`);
                    console.log(`   - Session ID: ${req.sessionID}`);
                    console.log(`   - Müşteri ID: ${req.session.musteriId}`);
                    console.log(`   - Email: ${user.email}`);
                    console.log(`   - Ad: ${req.session.musteriAd}`);
                    console.log(`   - Session data:`, JSON.stringify(req.session, null, 2));
                    
                    return res.json({
                        success: true,
                        message: 'Giriş başarılı',
                        role: 'musteri',
                        redirectUrl: '/'
                    });
                });
                return; // req.session.save callback içinde response gönderildiği için return
            }
        } catch (error) {
            console.error('❌ Müşteri tablosu sorgusu hatası:', error.message);
            // Hata olsa bile devam et, admin kontrolüne geç
        }
        
        // 🔷 2) MÜŞTERİ BULUNAMADIYSA YÖNETİCİ TABLOSUNU KONTROL ET
        // Yönetici girişi SADECE yoneticiler tablosundan yapılacak
        try {
            // E-posta alanına "admin" yazılmışsa direkt admin olarak kabul et
            let searchEmail = email;
            if (email === 'admin' || email.toLowerCase() === 'admin') {
                searchEmail = 'admin';
            }
            
            // Önce kullanici_adi ile kullanıcıyı bul
            const adminQuery = `SELECT * FROM yoneticiler WHERE kullanici_adi = ?`;
            const [admins] = await db.pool.execute(adminQuery, [searchEmail]);
            
            if (admins && admins.length > 0) {
                const admin = admins[0];
                const storedPassword = admin.sifre;
                
                // Şifre kontrolü (hash'li veya düz)
                let passwordMatch = false;
                
                if (!storedPassword) {
                    console.warn('⚠️ Admin şifresi boş');
                } else {
                    // Önce direkt karşılaştır (düz metin şifreler için)
                    if (storedPassword === password) {
                        passwordMatch = true;
                        console.log('✅ Şifre direkt karşılaştırma ile eşleşti (düz metin)');
                    } else {
                        // Hash'li şifre kontrolü
                        try {
                            passwordMatch = await bcrypt.compare(password, storedPassword);
                            if (passwordMatch) {
                                console.log('✅ Şifre bcrypt ile eşleşti (hash\'li)');
                            }
                        } catch (e) {
                            // bcrypt hatası - şifre hash'li değil, zaten yukarıda kontrol edildi
                            passwordMatch = false;
                        }
                    }
                }
                
                if (passwordMatch) {
                    // Yönetici tablosunun ID kolonunu dinamik olarak tespit et
                    const adminIdColumn = await db.detectTableIdColumn('yoneticiler');
                    
                    // Session oluştur
                    req.session.role = 'admin';
                    req.session.adminId = admin[adminIdColumn] || admin.id;
                    req.session.userId = admin[adminIdColumn] || admin.id; // Geriye uyumluluk için
                    req.session.userEmail = admin.kullanici_adi;
                    req.session.userName = admin.ad_soyad || admin.kullanici_adi;
                    
                    // Session'ı kaydet ve response'u içeride gönder
                    req.session.save((err) => {
                        if (err) {
                            console.error('❌ Session kaydedilirken hata:', err);
                            return res.status(500).json({
                                success: false,
                                message: 'Session kaydedilirken hata oluştu'
                            });
                        }
                        
                        console.log(`✅ Admin girişi başarılı!`);
                        console.log(`   - Admin ID: ${req.session.adminId}`);
                        console.log(`   - Role: ${req.session.role}`);
                        console.log(`   - Kullanıcı Adı: ${req.session.userEmail}`);
                        
                        return res.json({
                            success: true,
                            message: 'Admin girişi başarılı',
                            role: 'admin',
                            redirectUrl: '/adminPanel'
                        });
                    });
                    return; // req.session.save callback içinde response gönderildiği için return
                } else {
                    console.warn('❌ Admin şifresi eşleşmedi');
                }
            } else {
                console.warn(`⚠️ Admin bulunamadı: kullanici_adi = ${email}`);
            }
        } catch (error) {
            console.error('❌ Yönetici tablosu sorgusu hatası:', error.message);
            // Hata olsa bile devam et, aşağıdaki hata mesajını göster
        }
        
        // 🔷 3) HER İKİ TABLODA DA BULUNAMADI - HATA MESAJI
        return res.status(401).json({
            success: false,
            message: 'Kullanıcı adı veya şifre hatalı'
        });
        
    } catch (error) {
        console.error('Login hatası:', error);
        return res.status(500).json({
            success: false,
            message: 'Giriş sırasında bir hata oluştu'
        });
    }
}

// Register işlemi - MUSTERILER tablosuna kayıt
async function register(req, res) {
    try {
        const { name, email, phone, password, gender, address } = req.body;
        
        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Ad, e-posta ve şifre gereklidir'
            });
        }
        
        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Şifre en az 6 karakter olmalıdır'
            });
        }
        
        // Ad ve soyadı ayır (formdan "Ad Soyad" geliyor)
        let ad = name.trim();
        let soyad = '';
        
        const nameParts = ad.split(' ');
        if (nameParts.length > 1) {
            soyad = nameParts.slice(1).join(' ');
            ad = nameParts[0];
        }
        
        // Email benzersizlik kontrolü - MUSTERILER tablosunda
        const checkQuery = `SELECT * FROM musteriler WHERE email = ?`;
        const [existing] = await db.pool.execute(checkQuery, [email]);
        
        if (existing.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Bu e-posta adresi zaten kullanılıyor'
            });
        }
        
        // Şifreyi düz metin olarak kaydet (hash kullanma - kayıt ile giriş aynı formatı kullanmalı)
        // Cinsiyet ve adres opsiyonel
        const cinsiyet = gender || 'Belirtilmemis';
        const adres = address || null;
        
        // Telefon numarasını temizle ve kontrol et
        let telefon = phone ? phone.trim() : null;
        if (telefon && telefon.length === 0) {
            telefon = null;
        }
        
        console.log(`📝 Müşteri kaydediliyor: ad=${ad}, soyad=${soyad}, email=${email}, telefon=${telefon}`);
        
        // MUSTERILER tablosuna INSERT (şifre düz metin)
        const insertQuery = `
            INSERT INTO musteriler (ad, soyad, email, sifre, telefon, cinsiyet, kayit_tarihi, adres)
            VALUES (?, ?, ?, ?, ?, ?, NOW(), ?)
        `;
        
        await db.pool.execute(insertQuery, [ad, soyad, email, password, telefon, cinsiyet, adres]);
        
        console.log(`✅ Yeni müşteri kaydedildi: ${email}`);
        
        return res.json({
            success: true,
            message: 'Kayıt başarılı! Giriş yapabilirsiniz.'
        });
        
    } catch (error) {
        console.error('Register hatası:', error);
        
        // Eğer email unique constraint hatası varsa
        if (error.code === 'ER_DUP_ENTRY' || error.message.includes('Duplicate entry')) {
            return res.status(400).json({
                success: false,
                message: 'Bu e-posta adresi zaten kullanılıyor'
            });
        }
        
        return res.status(500).json({
            success: false,
            message: 'Kayıt sırasında bir hata oluştu: ' + error.message
        });
    }
}

// Logout işlemi - Session'ı tamamen sil
function logout(req, res) {
    req.session.destroy((err) => {
        if (err) {
            console.error('Logout hatası:', err);
            return res.status(500).json({
                success: false,
                message: 'Çıkış yapılırken bir hata oluştu'
            });
        }
        
        res.clearCookie('connect.sid');
        console.log('✅ Kullanıcı çıkış yaptı');
        return res.json({
            success: true,
            message: 'Çıkış başarılı',
            redirectUrl: '/'
        });
    });
}

// Session kontrolü - Müşteri giriş yapmış mı kontrol et
function checkSession(req, res) {
    try {
        // Session'da musteriId kontrolü yap
        if (req.session && req.session.musteriId) {
            // Müşteri giriş yapmış
            return res.json({
                success: true,
                musteriGiris: true,
                role: 'musteri',
                musteriId: req.session.musteriId,
                userId: req.session.musteriId,
                userName: req.session.userName || req.session.musteriAd
            });
        } else if (req.session && req.session.role === 'admin') {
            // Admin giriş yapmış - müşteri değil
            return res.json({
                success: true,
                musteriGiris: false,
                role: 'admin',
                adminId: req.session.adminId
            });
        } else {
            // Giriş yapılmamış
            return res.json({
                success: true,
                musteriGiris: false,
                role: null
            });
        }
    } catch (error) {
        console.error('Session kontrolü hatası:', error);
        return res.json({
            success: false,
            musteriGiris: false,
            role: null
        });
    }
}

// 5) Navbar login kontrolü için endpoint - PROMPT KURALI
// GET /auth/status --> { loggedIn: true, musteriId, ad }
function getAuthStatus(req, res) {
    try {
        if (req.session && req.session.musteriId) {
            return res.json({
                loggedIn: true,
                musteriId: req.session.musteriId,
                ad: req.session.musteriAd || null
            });
        }
        return res.json({ loggedIn: false });
    } catch (error) {
        console.error('Auth status kontrolü hatası:', error);
        return res.json({ loggedIn: false });
    }
}

// Müşteri profil bilgilerini getir
async function getProfile(req, res) {
    try {
        if (!req.session || !req.session.musteriId) {
            return res.status(401).json({
                success: false,
                message: 'Giriş yapmanız gerekiyor'
            });
        }

        const musteriId = req.session.musteriId;
        
        // ID kolonunu dinamik olarak tespit et
        const musteriIdColumn = await db.detectTableIdColumn('musteriler');
        
        const query = `SELECT ${musteriIdColumn} as musteri_id, ad, soyad, email, telefon, adres, cinsiyet FROM musteriler WHERE ${musteriIdColumn} = ?`;
        const [rows] = await db.pool.execute(query, [musteriId]);
        
        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const user = rows[0];
        
        return res.json({
            success: true,
            user: {
                musteri_id: user.musteri_id,
                ad: user.ad || '',
                soyad: user.soyad || '',
                ad_soyad: `${user.ad || ''} ${user.soyad || ''}`.trim(),
                email: user.email || '',
                telefon: user.telefon || '',
                adres: user.adres || '',
                cinsiyet: user.cinsiyet || ''
            }
        });
    } catch (error) {
        console.error('Profil bilgileri getirilirken hata:', error);
        return res.status(500).json({
            success: false,
            message: 'Profil bilgileri getirilirken bir hata oluştu'
        });
    }
}

// Profil güncelleme
async function updateProfile(req, res) {
    try {
        if (!req.session || !req.session.musteriId) {
            return res.status(401).json({
                success: false,
                message: 'Giriş yapmanız gerekiyor'
            });
        }

        const musteriId = req.session.musteriId;
        const { adSoyad, telefon, adres } = req.body;

        if (!adSoyad) {
            return res.status(400).json({
                success: false,
                message: 'Ad soyad gereklidir'
            });
        }

        // Ad ve soyadı ayır
        const nameParts = adSoyad.trim().split(' ');
        const ad = nameParts[0] || '';
        const soyad = nameParts.slice(1).join(' ') || '';

        const updateQuery = `
            UPDATE musteriler 
            SET ad = ?, soyad = ?, telefon = ?, adres = ?
            WHERE musteri_id = ?
        `;

        await db.pool.execute(updateQuery, [ad, soyad, telefon || null, adres || null, musteriId]);

        // Session'ı güncelle
        req.session.musteriAd = ad;
        req.session.userName = adSoyad;

        console.log(`✅ Profil güncellendi: Müşteri ID ${musteriId}`);

        return res.json({
            success: true,
            message: 'Profil başarıyla güncellendi'
        });

    } catch (error) {
        console.error('Profil güncelleme hatası:', error);
        return res.status(500).json({
            success: false,
            message: 'Profil güncellenirken bir hata oluştu'
        });
    }
}

// Şifre değiştirme
async function changePassword(req, res) {
    try {
        if (!req.session || !req.session.musteriId) {
            return res.status(401).json({
                success: false,
                message: 'Giriş yapmanız gerekiyor'
            });
        }

        const musteriId = req.session.musteriId;
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                success: false,
                message: 'Mevcut ve yeni şifre gereklidir'
            });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Yeni şifre en az 6 karakter olmalıdır'
            });
        }

        // Mevcut şifreyi kontrol et
        const [users] = await db.pool.execute(
            'SELECT sifre FROM musteriler WHERE musteri_id = ?',
            [musteriId]
        );

        if (users.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const storedPassword = users[0].sifre;

        // Şifre kontrolü (düz metin karşılaştırma - mevcut sistemle uyumlu)
        if (storedPassword !== currentPassword) {
            return res.status(400).json({
                success: false,
                message: 'Mevcut şifre hatalı'
            });
        }

        // Yeni şifreyi kaydet
        await db.pool.execute(
            'UPDATE musteriler SET sifre = ? WHERE musteri_id = ?',
            [newPassword, musteriId]
        );

        console.log(`✅ Şifre değiştirildi: Müşteri ID ${musteriId}`);

        return res.json({
            success: true,
            message: 'Şifre başarıyla değiştirildi'
        });

    } catch (error) {
        console.error('Şifre değiştirme hatası:', error);
        return res.status(500).json({
            success: false,
            message: 'Şifre değiştirilirken bir hata oluştu'
        });
    }
}



module.exports = {
    login,
    register,
    logout,
    checkSession,
    getAuthStatus,
    getProfile,
    updateProfile,
    changePassword
};
