/* ------------------------------------------------------ */
/*                    API CONFIGURATION                   */
/* ------------------------------------------------------ */

// Backend API URL - Node.js Express server
const API_BASE_URL = window.location.origin || 'http://localhost:3000';

/* ------------------------------------------------------ */
/*                    AUTH API                             */
/* ------------------------------------------------------ */

const AuthAPI = {
    /**
     * Giriş yap - Önce customers tablosunda, yoksa admin tablosunda kontrol eder
     * @param {string} emailOrUsername - E-posta veya kullanıcı adı
     * @param {string} password - Şifre
     * @returns {Promise<Object>} - { success: boolean, userType: 'customer'|'admin', user: Object }
     */
    async login(emailOrUsername, password) {
        try {
            // Önce Node.js backend'i dene
            const nodeBackend = `${window.location.origin}/api/auth/login`;
            const response = await fetch(nodeBackend, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({
                    email: emailOrUsername,
                    password: password
                })
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    return {
                        success: true,
                        userType: data.role === 'admin' ? 'admin' : 'customer',
                        role: data.role,
                        redirectUrl: data.redirectUrl,
                        user: {
                            id: data.userId,
                            email: data.userEmail,
                            ad_soyad: data.userName
                        }
                    };
                }
            }
            
            // Node.js backend çalışmıyorsa PHP backend'i dene
            const phpBackend = `${API_BASE_URL}/login.php`;
            const phpResponse = await fetch(phpBackend, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    email_or_username: emailOrUsername,
                    password: password
                })
            });

            const data = await phpResponse.json();

            if (!phpResponse.ok || !data.success) {
                throw new Error(data.message || 'Giriş başarısız');
            }

            return data;
        } catch (error) {
            // Eğer backend'e ulaşılamazsa, localStorage ile mock login yap (geliştirme için)
            console.warn('Backend API\'ye ulaşılamadı, mock login yapılıyor:', error);
            
            // Mock data - gerçek backend hazır olana kadar
            let mockUsers = JSON.parse(localStorage.getItem('mockUsers') || '[]');
            let mockAdmins = JSON.parse(localStorage.getItem('mockAdmins') || '[]');
            
            // Varsayılan admin kullanıcısı yoksa oluştur
            if (mockAdmins.length === 0) {
                mockAdmins = [{
                    id: 1,
                    ad_soyad: 'Admin Kullanıcı',
                    kullanici_adi: 'admin',
                    email: 'admin@keskinfirin.com',
                    sifre: 'admin123'
                }];
                localStorage.setItem('mockAdmins', JSON.stringify(mockAdmins));
            }
            
            // Önce customers tablosunda kontrol et
            const customer = mockUsers.find(u => {
                const emailMatch = u.email && u.email.toLowerCase() === emailOrUsername.toLowerCase();
                const usernameMatch = u.kullanici_adi && u.kullanici_adi.toLowerCase() === emailOrUsername.toLowerCase();
                const passwordMatch = u.password === password;
                
                return (emailMatch || usernameMatch) && passwordMatch;
            });
            
            if (customer) {
                return {
                    success: true,
                    userType: 'customer',
                    user: {
                        id: customer.id,
                        ad_soyad: customer.ad_soyad,
                        email: customer.email,
                        telefon: customer.telefon
                    }
                };
            }
            
            // Customers'ta bulunamadıysa admin tablosunda kontrol et
            const admin = mockAdmins.find(a => {
                const emailMatch = a.email && a.email.toLowerCase() === emailOrUsername.toLowerCase();
                const usernameMatch = a.kullanici_adi && a.kullanici_adi.toLowerCase() === emailOrUsername.toLowerCase();
                const passwordMatch = a.sifre === password;
                
                return (emailMatch || usernameMatch) && passwordMatch;
            });
            
            if (admin) {
                return {
                    success: true,
                    userType: 'admin',
                    user: {
                        id: admin.id,
                        ad_soyad: admin.ad_soyad,
                        kullanici_adi: admin.kullanici_adi,
                        email: admin.email
                    }
                };
            }
            
            throw new Error('Kullanıcı adı veya şifre hatalı');
        }
    },

    /**
     * Yeni kullanıcı kaydı
     * @param {string} name - Ad soyad
     * @param {string} email - E-posta
     * @param {string} phone - Telefon
     * @param {string} password - Şifre
     * @returns {Promise<Object>} - { success: boolean, message: string }
     */
    async register(name, email, phone, password) {
        try {
            // Önce Node.js backend'i dene
            const nodeBackend = `${window.location.origin}/api/auth/register`;
            const response = await fetch(nodeBackend, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({
                    name: name,
                    email: email,
                    phone: phone,
                    password: password
                })
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    return data;
                }
            }
            
            // Node.js backend çalışmıyorsa PHP backend'i dene
            const phpBackend = `${API_BASE_URL}/register.php`;
            const phpResponse = await fetch(phpBackend, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    ad_soyad: name,
                    email: email,
                    telefon: phone,
                    password: password
                })
            });

            const data = await phpResponse.json();

            if (!phpResponse.ok || !data.success) {
                throw new Error(data.message || 'Kayıt başarısız');
            }

            return data;
        } catch (error) {
            // Eğer backend'e ulaşılamazsa, localStorage ile mock register yap
            console.warn('Backend API\'ye ulaşılamadı, mock register yapılıyor:', error);
            
            const mockUsers = JSON.parse(localStorage.getItem('mockUsers') || '[]');
            
            // E-posta kontrolü
            if (mockUsers.find(u => u.email === email)) {
                throw new Error('Bu e-posta adresi zaten kullanılıyor');
            }
            
            // Yeni kullanıcı ekle
            const newUser = {
                id: Date.now(),
                ad_soyad: name,
                email: email,
                telefon: phone,
                password: password, // Gerçek uygulamada hash'lenmeli
                created_at: new Date().toISOString()
            };
            
            mockUsers.push(newUser);
            localStorage.setItem('mockUsers', JSON.stringify(mockUsers));
            
            return {
                success: true,
                message: 'Kayıt başarılı'
            };
        }
    }
};

/* ------------------------------------------------------ */
/*                    ADMIN API (Eski - Uyumluluk için)   */
/* ------------------------------------------------------ */

const AdminAPI = {
    async login(kullaniciAdi, sifre) {
        // AuthAPI.login'i kullan
        const result = await AuthAPI.login(kullaniciAdi, sifre);
        
        if (result.userType === 'admin') {
            return {
                success: true,
                yonetici: result.user
            };
        }
        
        throw new Error('Yönetici girişi başarısız');
    }
};

