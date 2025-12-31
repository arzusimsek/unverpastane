/* ------------------------------------------------------ */
/*                    GENEL FONKSİYONLAR                   */
/* ------------------------------------------------------ */

// Sayfa yüklendiğinde
document.addEventListener('DOMContentLoaded', () => {
    loadProfileData();
    updateCartBadge();
    updateMiniCart();
    initMiniCartEvents();
    initLoginModal();
    initProductModal();
    updateAccountLink();
    updateNavbarAuthStatus(); // Navbar giriş durumunu kontrol et
});

let selectedFruits = [];
const maxFruits = 2;
let selectedSize = '4';
let selectedCream = 'vanilya';
let currentQuantityGrams = 500; // Şerbetli tatlılar için başlangıç miktarı (500gr)
let currentPieceQuantity = 1; // Ekler/kurabiyeler için başlangıç adedi

/* ------------------------------------------------------ */
/*                    HESAP LİNKİ                          */
/* ------------------------------------------------------ */

function updateAccountLink() {
    // Bu fonksiyon artık updateNavbarAuthStatus() tarafından yönetiliyor
    // Geriye uyumluluk için boş bırakıldı
    console.log('⚠️ updateAccountLink() deprecated - updateNavbarAuthStatus() kullanılıyor');
}

// Navbar giriş durumu kontrolü - Backend session kontrolü ile
async function updateNavbarAuthStatus() {
    try {
        const response = await fetch('/api/auth/status', {
            credentials: 'include'
        });

        if (!response.ok) {
            console.warn('⚠️ Auth status kontrolü başarısız');
            return;
        }

        const data = await response.json();

        const girisYap = document.getElementById('girisYapLink');
        const hesabim = document.getElementById('hesabimLink');
        const cikisYap = document.getElementById('cikisYapLink');

        if (data.loggedIn) {
            // Giriş yapılmış - Giriş Yap'ı gizle, Hesabım ve Çıkış Yap'ı göster
            if (girisYap) {
                girisYap.style.display = 'none';
                // Ana sayfada modal açmak yerine direkt link kullan
                girisYap.onclick = null;
                girisYap.href = 'giris.html';
            }
            if (hesabim) {
                hesabim.style.display = 'inline-block';
                // Kullanıcı adını göster
                if (data.ad) {
                    hesabim.textContent = data.ad;
                } else {
                    hesabim.textContent = 'Hesabım';
                }
            }
            if (cikisYap) cikisYap.style.display = 'inline-block';

            // Siparişlerim linkini normal çalışır hale getir
            const siparislerimLink = document.querySelector('a[href="siparislerim.html"]');
            if (siparislerimLink) {
                siparislerimLink.onclick = null; // Özel onclick'i kaldır
                siparislerimLink.href = 'siparislerim.html'; // Normal link olarak çalışsın
            }

            console.log('✅ Müşteri giriş yapmış - Navbar güncellendi');
        } else {
            // Giriş yapılmamış - Giriş Yap'ı göster, Hesabım ve Çıkış Yap'ı gizle
            if (girisYap) {
                girisYap.style.display = 'inline-block';
                girisYap.textContent = 'Giriş Yap';
                // Giriş yapılmamışsa direkt giriş sayfasına yönlendir (siparişlerim sayfasındaki gibi)
                girisYap.href = 'giris.html';
                girisYap.onclick = null; // Modal açma işlemini kaldır
                girisYap.classList.remove('login-nav-btn');
            }
            if (hesabim) hesabim.style.display = 'none';
            if (cikisYap) cikisYap.style.display = 'none';

            // Siparişlerim linkine tıklandığında da kontrol yap
            const siparislerimLink = document.querySelector('a[href="siparislerim.html"]');
            if (siparislerimLink) {
                siparislerimLink.onclick = async (e) => {
                    e.preventDefault();
                    // Giriş durumunu kontrol et
                    try {
                        const authResponse = await fetch('/api/auth/status', {
                            credentials: 'include'
                        });

                        if (!authResponse.ok || !(await authResponse.json()).loggedIn) {
                            // Giriş yapılmamış, giriş sayfasına yönlendir
                            console.log('❌ Giriş yapılmamış! Giriş sayfasına yönlendiriliyor...');
                            window.location.href = '/giris.html';
                            return;
                        }

                        // Giriş yapılmış, siparişlerim sayfasına git
                        window.location.href = '/siparislerim.html';
                    } catch (error) {
                        console.error('❌ Giriş kontrolü hatası:', error);
                        window.location.href = '/giris.html';
                    }
                };
            }

            console.log('🔒 Müşteri giriş yapmamış - Navbar güncellendi');
        }
    } catch (error) {
        console.error('❌ Navbar auth status kontrolü hatası:', error);
    }
}

async function logout() {
    // Backend logout çağrısı yap
    try {
        const apiUrl = window.location.origin || 'http://localhost:3000';
        const response = await fetch(`${apiUrl}/api/auth/logout`, {
            method: 'POST',
            credentials: 'include'
        });

        const data = await response.json();

        // Tüm kullanıcı bilgilerini temizle
        localStorage.clear();

        // Kullanıcıyı giriş sayfasına yönlendir
        window.location.href = data.redirectUrl || '/giris';
    } catch (error) {
        // Hata olursa bile çıkış yap
        localStorage.clear();
        window.location.href = '/giris';
    }
}

async function adminLogout() {
    // Admin çıkış fonksiyonu
    await logout();
}

/* ------------------------------------------------------ */
/*                    GİRİŞ MODAL                          */
/* ------------------------------------------------------ */

function initLoginModal() {
    // Tab değiştirme
    document.querySelectorAll('.login-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.login-tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.login-form').forEach(f => f.classList.remove('active'));

            tab.classList.add('active');
            const tabName = tab.dataset.tab;
            const form = document.getElementById(tabName + 'LoginForm');
            if (form) form.classList.add('active');
        });
    });

    // E-posta ile giriş
    const emailForm = document.getElementById('emailLoginForm');
    if (emailForm) {
        emailForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = document.getElementById('loginEmail').value;
            const password = document.getElementById('loginPassword').value;

            if (!email || !password) {
                showMessage('Lütfen tüm alanları doldurun', 'error');
                return;
            }

            try {
                // Backend'e login isteği gönder
                const response = await fetch('/api/auth/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    credentials: 'include',
                    body: JSON.stringify({
                        email: email,
                        password: password
                    })
                });

                const data = await response.json();

                if (data.success) {
                    showMessage('Giriş başarılı!', 'success');
                    closeLoginModal();
                    // Navbar'ı güncelle
                    await updateNavbarAuthStatus();
                } else {
                    showMessage(data.message || 'Giriş başarısız', 'error');
                }
            } catch (error) {
                console.error('Login hatası:', error);
                showMessage('Giriş sırasında bir hata oluştu', 'error');
            }
        });
    }

    // Telefon ile giriş
    let otpSent = false;
    const phoneForm = document.getElementById('phoneLoginForm');
    if (phoneForm) {
        phoneForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const phone = document.getElementById('loginPhone')?.value;
            const btn = document.getElementById('phoneLoginBtn');

            if (!otpSent) {
                if (phone && phone.length >= 10) {
                    const otpSection = document.getElementById('otpSection');
                    if (otpSection) otpSection.classList.remove('hidden');
                    if (btn) btn.textContent = 'Giriş Yap';
                    otpSent = true;
                    showMessage('Doğrulama kodu gönderildi!', 'success');
                    document.querySelector('.otp-input')?.focus();
                }
            } else {
                const otpInputs = document.querySelectorAll('.otp-input');
                let otp = '';
                otpInputs.forEach(input => otp += input.value);

                if (otp.length === 6) {
                    // Backend session sistemi kullanılıyor - localStorage gereksiz
                    showMessage('Giriş başarılı!', 'success');
                    closeLoginModal();
                    updateAccountLink();
                } else {
                    showMessage('Lütfen 6 haneli kodu girin', 'error');
                }
            }
        });
    }

    // OTP input geçişleri
    document.querySelectorAll('.otp-input').forEach((input, index) => {
        input.addEventListener('input', (e) => {
            if (e.target.value.length === 1 && index < 5) {
                document.querySelectorAll('.otp-input')[index + 1]?.focus();
            }
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !e.target.value && index > 0) {
                document.querySelectorAll('.otp-input')[index - 1]?.focus();
            }
        });
    });

    // Kayıt formu
    const registerForm = document.getElementById('registerForm');
    if (registerForm) {
        registerForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const name = document.getElementById('regName').value;
            const email = document.getElementById('regEmail').value;
            const phone = document.getElementById('regPhone').value;

            // Backend session sistemi kullanılıyor - localStorage gereksiz
            localStorage.setItem('userPhone', '+90' + phone);

            showMessage('Kayıt başarılı!', 'success');
            closeRegisterModal();
            closeLoginModal();
            updateAccountLink();
        });
    }
}

function openLoginModal() {
    const modal = document.getElementById('loginModal');
    if (modal) modal.classList.add('show');
}

function closeLoginModal() {
    const modal = document.getElementById('loginModal');
    if (modal) modal.classList.remove('show');
}

function showRegisterModal() {
    closeLoginModal();
    const modal = document.getElementById('registerModal');
    if (modal) modal.classList.add('show');
}

function closeRegisterModal() {
    const modal = document.getElementById('registerModal');
    if (modal) modal.classList.remove('show');
}

function togglePasswordVisibility(inputId) {
    const input = document.getElementById(inputId);
    if (input) {
        input.type = input.type === 'password' ? 'text' : 'password';
    }
}

function initFruitSelection() {
    const fruitCards = document.querySelectorAll('.fruit-card');

    fruitCards.forEach(card => {
        card.addEventListener('click', () => {
            const fruit = card.dataset.fruit;

            if (fruit === 'none') {
                selectedFruits = [];
                fruitCards.forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
            } else {
                const noneCard = document.querySelector('[data-fruit="none"]');
                if (noneCard) noneCard.classList.remove('selected');

                if (card.classList.contains('selected')) {
                    card.classList.remove('selected');
                    selectedFruits = selectedFruits.filter(f => f !== fruit);
                } else {
                    if (selectedFruits.length < maxFruits) {
                        card.classList.add('selected');
                        selectedFruits.push(fruit);
                    }
                }
            }
        });
    });
}

function initDateInput() {
    const dateInput = document.getElementById('deliveryDate');
    if (!dateInput) return;

    const today = new Date();
    today.setDate(today.getDate() + 3);
    const minDate = today.toISOString().split('T')[0];
    dateInput.min = minDate;
    dateInput.value = minDate;
}

function initImageUpload() {
    const uploadBtn = document.getElementById('uploadBtn');
    const imageFile = document.getElementById('imageFile');
    const uploadedFile = document.getElementById('uploadedFile');
    const fileName = document.getElementById('fileName');
    const removeFileBtn = document.getElementById('removeFile');

    if (!uploadBtn || !imageFile) return;

    uploadBtn.addEventListener('click', () => {
        imageFile.click();
    });

    imageFile.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            fileName.textContent = file.name;
            uploadedFile.style.display = 'flex';
        }
    });

    if (removeFileBtn) {
        removeFileBtn.addEventListener('click', () => {
            imageFile.value = '';
            uploadedFile.style.display = 'none';
        });
    }
}

function initAddToCart() {
    const addToCartBtn = document.querySelector('.add-to-cart-btn');
    if (!addToCartBtn) return;

    addToCartBtn.addEventListener('click', async () => {
        const deliveryDate = document.getElementById('deliveryDate')?.value;
        const imageFile = document.getElementById('imageFile')?.files[0];

        if (!deliveryDate) {
            alert('Lütfen teslim tarihi seçin');
            return;
        }

        let customImage = null;
        if (imageFile) {
            customImage = await getBase64(imageFile);
        }

        const orderData = {
            fruits: selectedFruits,
            deliveryDate: deliveryDate,
            customImage: customImage,
            price: 200
        };

        let cart = JSON.parse(localStorage.getItem('cart')) || [];
        cart.push(orderData);
        localStorage.setItem('cart', JSON.stringify(cart));

        alert('Sipariş sepete eklendi!');
    });
}

function getBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

/* ------------------------------------------------------ */
/*                    ÜRÜN MODAL                           */
/* ------------------------------------------------------ */

let currentProduct = null;
let modalSelectedFruits = []; // Artık {id, ad} objesi array'i
let modalSelectedSize = null; // Artık varyasyon_id olacak
let modalSelectedCream = null; // Artık {id, ad} objesi olacak
let modalSelectedSizePrice = 0;
let modalOptions = { sizes: [], creams: [], fruits: [] }; // Backend'den gelen seçenekler

// Meyve emoji mapping
function getFruitEmoji(fruitName) {
    const fruitMap = {
        'Çilek': '🍓',
        'Muz': '🍌',
        'Kivi': '🥝',
        'Frambuaz': '🫐',
        'Orman Meyvesi': '🍇',
        'Ananas': '🍍',
        'Meyve İstemiyorum': '🚫'
    };
    return fruitMap[fruitName] || '🍓';
}

// Boyut ikonu seç (boyut adına göre)
function getSizeIcon(boyutAdi, index) {
    if (boyutAdi.toLowerCase().includes('4') || index === 0) return '👥';
    if (boyutAdi.toLowerCase().includes('8') || index === 1) return '👨‍👩‍👧‍👦';
    if (boyutAdi.toLowerCase().includes('12') || index === 2) return '🎉';
    return '👥';
}

function initProductModal() {
    // Boyut seçimi - Event delegation kullan
    document.addEventListener('change', (e) => {
        if (e.target.matches('.size-option input[type="radio"]') && e.target.checked) {
            modalSelectedSize = e.target.value;
            const sizeOption = e.target.closest('.size-option');
            document.querySelectorAll('.size-option').forEach(opt => opt.classList.remove('selected'));
            sizeOption.classList.add('selected');
            updateProductSummary();
        }
    });

    // Krema seçimi - Event delegation kullan
    document.addEventListener('change', (e) => {
        if (e.target.matches('.cream-option input[type="radio"]') && e.target.checked) {
            modalSelectedCream = e.target.value;
            const creamOption = e.target.closest('.cream-option');
            document.querySelectorAll('.cream-option').forEach(opt => opt.classList.remove('selected'));
            creamOption.classList.add('selected');
            updateProductSummary();
        }
    });

    // Meyve seçimi
    document.querySelectorAll('.fruit-card-modal').forEach(card => {
        card.addEventListener('click', () => {
            const fruit = card.dataset.fruit;

            if (fruit === 'none') {
                modalSelectedFruits = [];
                document.querySelectorAll('.fruit-card-modal').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
            } else {
                const noneCard = document.querySelector('.fruit-card-modal[data-fruit="none"]');
                if (noneCard) noneCard.classList.remove('selected');

                if (card.classList.contains('selected')) {
                    card.classList.remove('selected');
                    modalSelectedFruits = modalSelectedFruits.filter(f => f !== fruit);
                } else {
                    if (modalSelectedFruits.length < maxFruits) {
                        card.classList.add('selected');
                        modalSelectedFruits.push(fruit);
                    }
                }
            }
            updateProductSummary();
        });
    });

    // Tarih değişimi
    const dateInput = document.getElementById('modalDeliveryDate');
    if (dateInput) {
        dateInput.addEventListener('change', updateProductSummary);
    }

    // Minimum tarih ayarla
    setMinDeliveryDate();

    // Not alanı için event listener
    const noteInput = document.getElementById('modalNote');
    if (noteInput) {
        noteInput.addEventListener('input', updateProductSummary);
    }
}


// Backend'den ürün detay seçeneklerini çek
async function loadProductDetailOptions(productId) {
    try {
        const response = await fetch(`/api/products/detail-options?productId=${productId}`, {
            method: 'GET',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();

        if (data.success) {
            return {
                sizes: data.sizes || [],
                creams: data.creams || [],
                fruits: data.fruits || [],
                isFirst12Products: data.isFirst12Products || false
            };
        } else {
            console.warn('⚠️ Backend\'den seçenek verisi alınamadı');
            return { sizes: [], creams: [], fruits: [], isFirst12Products: false };
        }
    } catch (error) {
        console.error('❌ Ürün detay seçenekleri yüklenirken hata:', error);
        return { sizes: [], creams: [], fruits: [], isFirst12Products: false };
    }
}

// Boyut seçeneklerini dinamik olarak göster
function renderSizeOptions(sizes, isFirst12Products) {
    const sizeOptionsContainer = document.querySelector('.size-options');
    if (!sizeOptionsContainer) return;

    // Mevcut içeriği temizle
    sizeOptionsContainer.innerHTML = '';

    if (sizes.length === 0) {
        sizeOptionsContainer.innerHTML = '<p style="padding: 20px; text-align: center; color: var(--text-grey);">Boyut seçeneği bulunamadı</p>';
        return;
    }

    // Boyut seçeneklerini oluştur
    sizes.forEach((size, index) => {
        const sizeIcon = getSizeIcon(size.boyut_adi, index);
        const sizeOption = document.createElement('label');
        sizeOption.className = 'size-option' + (index === 0 ? ' selected' : '');
        sizeOption.setAttribute('data-varyasyon-id', size.varyasyon_id);
        sizeOption.setAttribute('data-size-price', parseFloat(size.fiyat) || 0);
        sizeOption.setAttribute('data-size-name', size.boyut_adi || '');

        sizeOption.innerHTML = `
            <input type="radio" name="size" value="${size.varyasyon_id}" ${index === 0 ? 'checked' : ''}>
            <div class="size-option-content">
                <div class="size-icon">${sizeIcon}</div>
                <div class="size-details">
                    <span class="size-name">${size.boyut_adi || 'Standart'}</span>
                    <span class="size-desc">${index === 0 ? 'Küçük gruplar' : index === 1 ? 'Aile toplantıları' : 'Parti ve kutlamalar'}</span>
                </div>
                <div class="size-price">${parseFloat(size.fiyat).toFixed(2)}₺</div>
            </div>
            <div class="size-check">✓</div>
        `;

        // İlk boyutu varsayılan olarak seç
        if (index === 0) {
            modalSelectedSize = size.varyasyon_id;
            modalSelectedSizePrice = parseFloat(size.fiyat) || 0;
        }

        sizeOptionsContainer.appendChild(sizeOption);
    });

    console.log(`✅ ${sizes.length} boyut seçeneği render edildi`);
}

// Krema seçeneklerini dinamik olarak göster
function renderCreamOptions(creams) {
    const creamGridContainer = document.querySelector('.cream-grid');
    if (!creamGridContainer) return;

    // Mevcut içeriği temizle
    creamGridContainer.innerHTML = '';

    if (creams.length === 0) {
        creamGridContainer.innerHTML = '<p style="padding: 20px; text-align: center; color: var(--text-grey);">Krema seçeneği bulunamadı</p>';
        return;
    }

    // Krema seçeneklerini oluştur (artık {id, ad} formatında)
    creams.forEach((cream, index) => {
        const creamObj = typeof cream === 'string' ? { id: null, ad: cream } : cream; // Backward compatibility
        const creamValue = creamObj.ad.toLowerCase().replace(/\s+/g, '-').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
        const creamOption = document.createElement('label');
        creamOption.className = 'cream-option';
        creamOption.setAttribute('data-cream', creamValue);
        creamOption.setAttribute('data-cream-name', creamObj.ad);
        creamOption.setAttribute('data-cream-id', creamObj.id || '');

        creamOption.innerHTML = `
            <input type="radio" name="cream" value="${creamValue}">
            <div class="cream-option-content">
                <span class="cream-name">${creamObj.ad}</span>
            </div>
            <div class="cream-check">✓</div>
        `;

        creamGridContainer.appendChild(creamOption);
    });
}

// Meyve seçeneklerini dinamik olarak göster
function renderFruitOptions(fruits) {
    const fruitGridContainer = document.querySelector('.fruit-grid-modal');
    if (!fruitGridContainer) return;

    // Mevcut içeriği temizle
    fruitGridContainer.innerHTML = '';

    // "Meyve İstemiyorum" seçeneğini ekle
    const noneFruit = document.createElement('div');
    noneFruit.className = 'fruit-card-modal';
    noneFruit.setAttribute('data-fruit', 'none');
    noneFruit.innerHTML = `
        <span class="fruit-emoji-modal">🚫</span>
        <span class="fruit-name-modal">Meyve İstemiyorum</span>
        <div class="check-icon-modal">✓</div>
    `;
    fruitGridContainer.appendChild(noneFruit);

    // Backend'den gelen meyveleri ekle (artık {id, ad} formatında)
    fruits.forEach((fruit) => {
        const fruitObj = typeof fruit === 'string' ? { id: null, ad: fruit } : fruit; // Backward compatibility
        if (fruitObj.ad === 'Meyve İstemiyorum') return; // Zaten eklendi

        const fruitValue = fruitObj.ad.toLowerCase().replace(/\s+/g, '-').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
        const fruitCard = document.createElement('div');
        fruitCard.className = 'fruit-card-modal';
        fruitCard.setAttribute('data-fruit', fruitValue);
        fruitCard.setAttribute('data-fruit-name', fruitObj.ad);
        fruitCard.setAttribute('data-fruit-id', fruitObj.id || '');

        fruitCard.innerHTML = `
            <span class="fruit-emoji-modal">${getFruitEmoji(fruitObj.ad)}</span>
            <span class="fruit-name-modal">${fruitObj.ad}</span>
        `;

        fruitGridContainer.appendChild(fruitCard);
    });
}

// Event listener'ları yeniden bağla
function rebindModalEventListeners() {
    // Boyut seçimi event listener'ları
    document.querySelectorAll('.size-option input[type="radio"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.checked) {
                const sizeOption = e.target.closest('.size-option');
                const varyasyonId = sizeOption.getAttribute('data-varyasyon-id');
                const sizePrice = parseFloat(sizeOption.getAttribute('data-size-price')) || 0;
                const sizeName = sizeOption.getAttribute('data-size-name') || sizeOption.querySelector('.size-name')?.textContent || '';

                modalSelectedSize = varyasyonId;
                modalSelectedSizePrice = sizePrice;

                document.querySelectorAll('.size-option').forEach(opt => opt.classList.remove('selected'));
                sizeOption.classList.add('selected');

                // Pastalar için boyut seçimi yapıldı, miktar kontrolleri gerekmiyor

                updateProductSummary();
            }
        });
    });

    // Krema seçimi event listener'ları
    document.querySelectorAll('.cream-option input[type="radio"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.checked) {
                const creamOption = e.target.closest('.cream-option');
                const creamName = creamOption.getAttribute('data-cream-name');
                const creamId = creamOption.getAttribute('data-cream-id');

                modalSelectedCream = {
                    id: creamId ? parseInt(creamId) : null,
                    ad: creamName
                };

                document.querySelectorAll('.cream-option').forEach(opt => opt.classList.remove('selected'));
                creamOption.classList.add('selected');
                updateProductSummary();
            }
        });
    });

    // Meyve seçimi event listener'ları (max 2 adet kontrolü ile)
    document.querySelectorAll('.fruit-card-modal').forEach(card => {
        card.addEventListener('click', () => {
            const fruitName = card.getAttribute('data-fruit-name') || card.getAttribute('data-fruit');
            const fruitId = card.getAttribute('data-fruit-id');

            if (card.getAttribute('data-fruit') === 'none') {
                modalSelectedFruits = [];
                document.querySelectorAll('.fruit-card-modal').forEach(c => c.classList.remove('selected'));
                card.classList.add('selected');
            } else {
                const noneCard = document.querySelector('.fruit-card-modal[data-fruit="none"]');
                if (noneCard) noneCard.classList.remove('selected');

                const fruitObj = {
                    id: fruitId ? parseInt(fruitId) : null,
                    ad: fruitName
                };

                if (card.classList.contains('selected')) {
                    card.classList.remove('selected');
                    modalSelectedFruits = modalSelectedFruits.filter(f => f.ad !== fruitName);
                } else {
                    // Max 2 meyve kontrolü
                    if (modalSelectedFruits.length < maxFruits) {
                        card.classList.add('selected');
                        modalSelectedFruits.push(fruitObj);
                    } else {
                        // 2 meyve seçilmiş, yeni seçim yapılamaz
                        return;
                    }
                }
            }
            updateProductSummary();
        });
    });
}

// Async olarak açılan modal fonksiyonu
async function openProductModal(btn) {
    const card = btn.closest('.cake-card');
    if (!card) return;

    const productId = card.dataset.id;
    const productCategory = card.dataset.category || 'cakes';
    const isCake = productCategory === 'cakes';

    currentProduct = {
        id: productId,
        name: card.dataset.name,
        price: parseFloat(card.dataset.price) || 0,
        image: card.dataset.image,
        desc: card.dataset.desc,
        category: productCategory
    };

    // Modal içeriğini güncelle
    document.getElementById('modalProductName').textContent = currentProduct.name;
    document.getElementById('modalProductImage').src = currentProduct.image;
    document.getElementById('modalProductSubtitle').textContent = `${currentProduct.name} için teslim tarihini seçin.`;

    // Modal'ı göster (loading durumu)
    const modal = document.getElementById('productModal');
    if (modal) modal.classList.add('show');

    // Loading göster
    const sizeOptionsContainer = document.querySelector('.size-options');
    const creamGridContainer = document.querySelector('.cream-grid');
    const fruitGridContainer = document.querySelector('.fruit-grid-modal');

    if (sizeOptionsContainer) sizeOptionsContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-grey);">Yükleniyor...</div>';
    if (creamGridContainer) creamGridContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-grey);">Yükleniyor...</div>';
    if (fruitGridContainer) fruitGridContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-grey);">Yükleniyor...</div>';

    // Bölümleri bul
    const sizeSection = document.querySelector('.option-section:first-of-type'); // Boyut bölümü (ilk option-section)
    const creamSection = document.querySelector('.option-section:nth-of-type(2)'); // Krema bölümü
    const fruitSection = document.querySelector('.option-section:nth-of-type(3)'); // Meyve bölümü
    const quantitySection = document.getElementById('quantitySection'); // Şerbetli tatlılar için miktar
    const pieceQuantitySection = document.getElementById('pieceQuantitySection'); // Ekler/kurabiyeler için adet
    const summaryCreamRow = document.getElementById('summaryCreamRow');

    // Miktarları sıfırla
    currentQuantityGrams = 500;
    currentPieceQuantity = 1;
    updateQuantityDisplay();
    updatePieceQuantityDisplay();

    if (isCake) {
        // Pastalar için: boyut, krema, meyve göster; miktar bölümlerini gizle
        if (sizeSection) sizeSection.style.display = 'block';
        if (creamSection) creamSection.style.display = 'block';
        if (fruitSection) fruitSection.style.display = 'block';
        if (summaryCreamRow) summaryCreamRow.style.display = 'flex';
        if (quantitySection) quantitySection.style.display = 'none';
        if (pieceQuantitySection) pieceQuantitySection.style.display = 'none';
    } else {
        // Pasta değilse: boyut, krema ve meyveyi gizle; miktar bölümlerini göster
        if (sizeSection) sizeSection.style.display = 'none';
        if (creamSection) creamSection.style.display = 'none';
        if (fruitSection) fruitSection.style.display = 'none';
        if (summaryCreamRow) summaryCreamRow.style.display = 'none';

        // Pastalar harici tüm ürünler için gramaj seçimi göster (500gr'dan başlar, 500gr artışlar)
        // Ekler, kurabiyeler ve şerbetli tatlılar dahil tüm kategoriler için gramaj seçimi
        if (quantitySection) quantitySection.style.display = 'block';
        if (pieceQuantitySection) pieceQuantitySection.style.display = 'none';
        // Miktarı 500gr'a sıfırla
        currentQuantityGrams = 500;
        updateQuantityDisplay();
    }

    // Seçimleri sıfırla
    modalSelectedFruits = [];
    modalSelectedSize = null;
    modalSelectedCream = null;
    modalSelectedSizePrice = 0;

    // Backend'den seçenekleri çek
    try {
        console.log(`📦 Ürün ${productId} için detay seçenekleri yükleniyor...`);
        const response = await fetch(`/api/products/detail-options/${productId}`);

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            console.error(`❌ Backend hatası (${response.status}):`, errorData);
            throw new Error(errorData.message || `HTTP ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();
        console.log('📦 Backend\'den gelen veri:', data);

        if (data.success) {
            const options = {
                sizes: data.sizes || [],
                creams: data.creams || [],
                fruits: data.fruits || [],
                isFirst12Products: data.isFirst12Products || false
            };
            modalOptions = options;

            // Boyut seçeneklerini göster (sadece pastalar için)
            if (isCake && options.sizes && options.sizes.length > 0) {
                renderSizeOptions(options.sizes, options.isFirst12Products);
            }

            // Krema ve meyve seçeneklerini göster (sadece pastalar için)
            if (isCake) {
                renderCreamOptions(options.creams);
                renderFruitOptions(options.fruits);
            }

            // Event listener'ları yeniden bağla
            rebindModalEventListeners();

            // Varsayılan seçimleri yap
            if (options.sizes.length > 0) {
                const firstSize = options.sizes[0];
                modalSelectedSize = firstSize.varyasyon_id;
                modalSelectedSizePrice = parseFloat(firstSize.fiyat) || 0;
                const firstSizeRadio = document.querySelector(`.size-option[data-varyasyon-id="${firstSize.varyasyon_id}"] input`);
                const firstSizeOption = document.querySelector(`.size-option[data-varyasyon-id="${firstSize.varyasyon_id}"]`);
                if (firstSizeRadio) firstSizeRadio.checked = true;
                if (firstSizeOption) firstSizeOption.classList.add('selected');

            }

            if (isCake) {

                // İlk kremayı varsayılan olarak seç
                if (options.creams.length > 0) {
                    const firstCream = typeof options.creams[0] === 'string' ? { id: null, ad: options.creams[0] } : options.creams[0];
                    modalSelectedCream = firstCream;
                    const firstCreamRadio = document.querySelector(`.cream-option[data-cream-name="${firstCream.ad}"] input`);
                    const firstCreamOption = document.querySelector(`.cream-option[data-cream-name="${firstCream.ad}"]`);
                    if (firstCreamRadio) firstCreamRadio.checked = true;
                    if (firstCreamOption) firstCreamOption.classList.add('selected');
                }

                // "Meyve İstemiyorum" varsayılan olarak seçili
                const noneFruitCard = document.querySelector('.fruit-card-modal[data-fruit="none"]');
                if (noneFruitCard) noneFruitCard.classList.add('selected');
            }

            // Not alanını sıfırla
            const noteInput = document.getElementById('modalNote');
            const noteRow = document.getElementById('summaryNoteRow');
            if (noteInput) noteInput.value = '';
            if (noteRow) noteRow.style.display = 'none';

            setMinDeliveryDate();
            updateProductSummary();
        } else {
            console.error('❌ Backend başarısız yanıt:', data);
            showMessage(data.message || 'Ürün seçenekleri getirilirken hata oluştu.', 'error');
        }
    } catch (error) {
        console.error('❌ Ürün detay seçenekleri yüklenirken hata:', error);
        console.error('❌ Hata detayı:', error.message, error.stack);
        showMessage(`Ürün seçenekleri yüklenirken bir hata oluştu: ${error.message}`, 'error');
    }
}

function closeProductModal() {
    const modal = document.getElementById('productModal');
    if (modal) modal.classList.remove('show');
    currentProduct = null;
}

function setMinDeliveryDate() {
    const dateInput = document.getElementById('modalDeliveryDate');
    if (!dateInput) return;

    const today = new Date();
    today.setDate(today.getDate() + 3);
    const minDate = today.toISOString().split('T')[0];
    dateInput.min = minDate;
    dateInput.value = minDate;
}

function updateProductSummary() {
    if (!currentProduct) return;

    const isCake = currentProduct.category === 'cakes';

    // Boyut bilgisini güncelle
    const sizeRow = document.getElementById('summarySizeRow');
    if (isCake) {
        if (modalSelectedSize) {
            const sizeOption = document.querySelector(`.size-option[data-varyasyon-id="${modalSelectedSize}"]`);
            if (sizeOption) {
                const sizeName = sizeOption.querySelector('.size-name').textContent;
                document.getElementById('summarySize').textContent = sizeName;
            }
        }
        if (sizeRow) sizeRow.style.display = 'flex';
    } else {
        if (sizeRow) sizeRow.style.display = 'none';
    }

    // Krema bilgisini güncelle (sadece pastalar için)
    const creamRow = document.getElementById('summaryCreamRow');
    if (isCake) {
        const creamText = typeof modalSelectedCream === 'string' ? modalSelectedCream : (modalSelectedCream?.ad || 'Pastacı Krema');
        document.getElementById('summaryCream').textContent = creamText;
        if (creamRow) creamRow.style.display = 'flex';
    } else {
        if (creamRow) creamRow.style.display = 'none';
    }

    // Meyve bilgisini güncelle (sadece pastalar için)
    const fruitRow = document.getElementById('summaryFruitRow');
    if (isCake) {
        if (modalSelectedFruits.length === 0) {
            document.getElementById('summaryFruit').textContent = 'Meyve İstemiyorum';
        } else {
            // Seçilen meyveleri direkt göster (artık {id, ad} objesi array'i)
            const fruitNames = modalSelectedFruits.map(f => typeof f === 'string' ? f : f.ad);
            document.getElementById('summaryFruit').textContent = fruitNames.join(', ');
        }
        if (fruitRow) fruitRow.style.display = 'flex';
    } else {
        if (fruitRow) fruitRow.style.display = 'none';
    }

    // Fiyat hesapla - artık modalSelectedSizePrice kullanılıyor
    let totalPrice = modalSelectedSizePrice || parseFloat(currentProduct.price) || 0;

    // Pastalar dışındaki ürünler için fiyat hesaplama (tümü gramaj bazlı - 500gr'dan başlar, 500gr artışlar)
    if (!isCake) {
        // Tüm kategoriler (ekler, kurabiyeler, şerbetli tatlılar vb.) için gramaj bazlı hesaplama
        const basePrice = totalPrice; // 500gr için temel fiyat
        const pricePerGram = basePrice / 500;
        totalPrice = pricePerGram * currentQuantityGrams;
    }

    document.getElementById('summaryTotal').textContent = totalPrice.toFixed(2) + ' ₺';

    // Tarih bilgisini güncelle
    const dateInput = document.getElementById('modalDeliveryDate');
    const dateRow = document.getElementById('summaryDateRow');
    const summaryDate = document.getElementById('summaryDate');

    if (dateInput && dateInput.value) {
        const date = new Date(dateInput.value);
        const formatted = date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
        if (summaryDate) summaryDate.textContent = formatted;
        if (dateRow) dateRow.style.display = 'flex';
    }

    // Not bilgisini güncelle
    const noteInput = document.getElementById('modalNote');
    const noteRow = document.getElementById('summaryNoteRow');
    const summaryNote = document.getElementById('summaryNote');

    if (noteInput) {
        const noteText = noteInput.value.trim();
        if (noteText) {
            if (summaryNote) summaryNote.textContent = noteText.length > 30 ? noteText.substring(0, 30) + '...' : noteText;
            if (noteRow) noteRow.style.display = 'flex';
        } else {
            if (noteRow) noteRow.style.display = 'none';
        }
    }
}

function addToCartDirect(btn) {
    const card = btn.closest('.cake-card');
    if (!card) return;

    const product = {
        name: card.dataset.name,
        price: parseInt(card.dataset.price),
        image: card.dataset.image,
        size: null,
        cream: null,
        fruits: null,
        deliveryDate: null, // Ekmek, kurabiye ve diğer için teslim tarihi gerekmiyor
        customImage: null,
        note: null,
        orderDate: new Date().toISOString().split('T')[0]
    };

    addToCart(product);
    showMessage(`${product.name} sepete eklendi!`, 'success');
    updateCartBadge();
    updateMiniCart();
}

function addToCartWithOptions() {
    if (!currentProduct) return;

    const dateInput = document.getElementById('modalDeliveryDate');

    if (!dateInput?.value) {
        showMessage('Lütfen teslim tarihi seçin', 'error');
        return;
    }

    const isCake = currentProduct.category === 'cakes';

    // Seçilen varyasyonun fiyatını doğru şekilde al
    let sizePrice = parseFloat(currentProduct.price) || 0;
    if (isCake && modalSelectedSize) {
        // Seçilen varyasyonun fiyatını data attribute'dan al
        const selectedSizeOption = document.querySelector(`.size-option[data-varyasyon-id="${modalSelectedSize}"]`);
        if (selectedSizeOption) {
            sizePrice = parseFloat(selectedSizeOption.getAttribute('data-size-price')) || 0;
        }
        // Eğer hala modalSelectedSizePrice varsa onu kullan (daha güncel)
        if (modalSelectedSizePrice && modalSelectedSizePrice > 0) {
            sizePrice = modalSelectedSizePrice;
        }
    }

    const noteInput = document.getElementById('modalNote');
    const note = noteInput?.value.trim() || null;

    // Fiyat hesapla - miktar ve adet dahil
    let finalPrice = sizePrice;

    // Pastalar dışındaki ürünler için fiyat hesaplama (tümü gramaj bazlı - 500gr'dan başlar, 500gr artışlar)
    if (!isCake) {
        // Tüm kategoriler (ekler, kurabiyeler, şerbetli tatlılar vb.) için gramaj bazlı hesaplama
        const basePrice = sizePrice; // 500gr için temel fiyat
        const pricePerGram = basePrice / 500;
        finalPrice = pricePerGram * currentQuantityGrams;
    }

    // Fiyatı yuvarla (2 ondalık basamak)
    finalPrice = parseFloat(finalPrice.toFixed(2));

    const product = {
        id: currentProduct.id, // Ürün ID'si
        name: currentProduct.name,
        price: finalPrice, // Hesaplanan toplam fiyat
        image: currentProduct.image,
        size: isCake ? (modalSelectedSize + ' Kişilik') : null,
        size_varyasyon_id: isCake ? modalSelectedSize : null, // Varyasyon ID'si
        cream: isCake ? (typeof modalSelectedCream === 'string' ? modalSelectedCream : modalSelectedCream?.ad) : null,
        cream_id: isCake ? (typeof modalSelectedCream === 'object' && modalSelectedCream ? modalSelectedCream.id : null) : null, // Krema ID'si
        fruits: isCake ? (modalSelectedFruits.length === 0 ? [] : modalSelectedFruits.map(f => typeof f === 'string' ? f : f.ad)) : null,
        fruit1_id: isCake ? (modalSelectedFruits.length > 0 && typeof modalSelectedFruits[0] === 'object' ? modalSelectedFruits[0].id : null) : null, // İlk meyve ID'si
        fruit2_id: isCake ? (modalSelectedFruits.length > 1 && typeof modalSelectedFruits[1] === 'object' ? modalSelectedFruits[1].id : null) : null, // İkinci meyve ID'si
        deliveryDate: dateInput.value,
        note: note,
        quantity_grams: !isCake ? currentQuantityGrams : null, // Pastalar harici tüm ürünler için gram (500gr'dan başlar, 500gr artışlar)
        quantity_piece: null, // Artık adet sistemi kullanılmıyor, tüm ürünler gramaj bazlı
        orderDate: new Date().toISOString().split('T')[0] // Sipariş tarihi
    };

    addToCart(product);
    closeProductModal();
    showMessage(`${currentProduct.name} sepete eklendi!`, 'success');
}

// Miktar artırma/azaltma fonksiyonları
function increaseQuantity() {
    if (!currentProduct) return;
    currentQuantityGrams += 500;
    updateQuantityDisplay();
    updateProductSummary();
}

function decreaseQuantity() {
    if (!currentProduct) return;
    // Minimum 500gr olabilir
    if (currentQuantityGrams > 500) {
        currentQuantityGrams -= 500;
        updateQuantityDisplay();
        updateProductSummary();
    }
}

function updateQuantityDisplay() {
    const quantityAmount = document.getElementById('quantityAmount');
    const decreaseBtn = document.getElementById('decreaseQuantityBtn');

    if (quantityAmount) {
        quantityAmount.textContent = currentQuantityGrams;
    }

    if (decreaseBtn) {
        // 500gr'dan fazla ise azalt butonunu göster
        decreaseBtn.style.display = currentQuantityGrams > 500 ? 'flex' : 'none';
    }
}

function increasePieceQuantity() {
    if (!currentProduct) return;
    currentPieceQuantity += 1;
    updatePieceQuantityDisplay();
    updateProductSummary();
}

function decreasePieceQuantity() {
    if (!currentProduct) return;
    if (currentPieceQuantity > 1) {
        currentPieceQuantity -= 1;
        updatePieceQuantityDisplay();
        updateProductSummary();
    }
}

function updatePieceQuantityDisplay() {
    const pieceQuantityAmount = document.getElementById('pieceQuantityAmount');
    const decreasePieceBtn = document.getElementById('decreasePieceBtn');

    if (pieceQuantityAmount) {
        pieceQuantityAmount.textContent = currentPieceQuantity;
    }

    if (decreasePieceBtn) {
        decreasePieceBtn.style.display = currentPieceQuantity > 1 ? 'flex' : 'none';
    }
}


/* ------------------------------------------------------ */
/*                    SEPET İŞLEMLERİ                      */
/* ------------------------------------------------------ */

function addToCart(product) {
    let cart = JSON.parse(localStorage.getItem('cart')) || [];
    cart.push(product);
    localStorage.setItem('cart', JSON.stringify(cart));
    updateCartBadge();
    updateMiniCart();
}

function updateCartBadge() {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const badges = document.querySelectorAll('.cart-badge');

    badges.forEach(badge => {
        badge.textContent = cart.length;
        badge.style.display = cart.length > 0 ? 'flex' : 'none';
    });
}

function updateMiniCart() {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const miniCartContent = document.querySelector('.mini-cart-content');

    if (!miniCartContent) return;

    if (cart.length === 0) {
        miniCartContent.innerHTML = `
            <p class="empty-mini-cart">Sepetiniz boş</p>
            <a href="index.html" class="browse-link">Ürünlere göz atın →</a>
        `;
        return;
    }

    let total = 0;
    let itemsHtml = '';

    cart.forEach((item, index) => {
        total += item.price;
        itemsHtml += `
            <div class="cart-item">
                <span>${item.name}</span>
                <strong>${item.price.toFixed(2)} ₺</strong>
            </div>
        `;
    });

    miniCartContent.innerHTML = `
        ${itemsHtml}
        <div class="cart-total">
            <span>Toplam:</span>
            <strong>${total.toFixed(2)} ₺</strong>
        </div>
        <a href="sepet.html" class="view-cart-btn">Sepeti Gör</a>
    `;
}

function initMiniCartEvents() {
    const cartIcon = document.querySelector('.cart-icon-wrapper');
    const miniCart = document.querySelector('#miniCart');

    if (cartIcon && miniCart) {
        cartIcon.addEventListener('click', (e) => {
            e.stopPropagation();
            miniCart.classList.toggle('show');
        });

        document.addEventListener('click', (e) => {
            if (!miniCart.contains(e.target) && !cartIcon.contains(e.target)) {
                miniCart.classList.remove('show');
            }
        });
    }
}

/* ------------------------------------------------------ */
/*                    MESAJ GÖSTERME                       */
/* ------------------------------------------------------ */

function showMessage(text, type = 'info') {
    let messageBox = document.getElementById('message-box');

    if (!messageBox) {
        messageBox = document.createElement('div');
        messageBox.id = 'message-box';
        messageBox.className = 'message-box';
        document.body.appendChild(messageBox);
    }

    messageBox.textContent = text;
    messageBox.className = `message-box ${type} show`;

    setTimeout(() => {
        messageBox.classList.remove('show');
    }, 3000);
}

/* ------------------------------------------------------ */
/*           HESABIM SAYFASI — DÜZENLE MODU               */
/* ------------------------------------------------------ */

let editing = false;

function toggleEdit() {
    const inputs = document.querySelectorAll('.profile-input');
    const editBtn = document.querySelector('.edit-btn');

    editing = !editing;

    inputs.forEach(input => {
        input.disabled = !editing;
        input.classList.toggle('editing', editing);
    });

    if (editBtn) {
        editBtn.textContent = editing ? 'Kaydet' : 'Düzenle';
    }

    if (!editing) {
        saveProfileData();
    }
}

function saveProfileData() {
    const data = {
        adsoyad: document.getElementById('adsoyad')?.value || '',
        email: document.getElementById('email')?.value || '',
        telefon: document.getElementById('telefon')?.value || '',
        adres: document.getElementById('adres')?.value || ''
    };

    localStorage.setItem('profileData', JSON.stringify(data));

    // Ayrıca localStorage'a da kaydet
    if (data.adsoyad) localStorage.setItem('userName', data.adsoyad);
    if (data.email) localStorage.setItem('userEmail', data.email);
    if (data.telefon) localStorage.setItem('userPhone', data.telefon);
    if (data.adres) localStorage.setItem('userAddress', data.adres);

    showMessage('Profil bilgileri kaydedildi', 'success');
}

function loadProfileData() {
    const saved = localStorage.getItem('profileData');

    if (saved) {
        const data = JSON.parse(saved);

        if (document.getElementById('adsoyad')) document.getElementById('adsoyad').value = data.adsoyad || '';
        if (document.getElementById('email')) document.getElementById('email').value = data.email || '';
        if (document.getElementById('telefon')) document.getElementById('telefon').value = data.telefon || '';
        if (document.getElementById('adres')) document.getElementById('adres').value = data.adres || '';
    }

    const userName = localStorage.getItem('userName');
    const userEmail = localStorage.getItem('userEmail');

    if (userName) {
        const nameDisplay = document.querySelector('.profile-info-name');
        const avatarEl = document.querySelector('.profile-avatar');
        if (nameDisplay) nameDisplay.textContent = userName;
        if (avatarEl) avatarEl.textContent = userName.charAt(0).toUpperCase();
    }

    if (userEmail) {
        const emailDisplay = document.querySelector('.profile-info-email');
        if (emailDisplay) emailDisplay.textContent = userEmail;
    }
}

/* ------------------------------------------------------ */
/*        ENTER BASILINCA FORMUN SUBMIT OLMASINI ENGELLE  */
/* ------------------------------------------------------ */

document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && editing) {
        e.preventDefault();
    }

    // ESC ile modalları kapat
    if (e.key === 'Escape') {
        closeProductModal();
        closeLoginModal();
        closeRegisterModal();
    }
});

/* ------------------------------------------------------ */
/*                SİPARİŞ DETAY MODAL                     */
/* ------------------------------------------------------ */

const orderModal = document.querySelector('#orderModal');
const orderDetailButtons = document.querySelectorAll('.order-details-btn');
const orderModalClose = document.querySelector('.order-modal-close');
const orderModalBackdrop = document.querySelector('.order-modal-backdrop');

function closeOrderModal() {
    if (orderModal) {
        orderModal.classList.remove('show');
    }
}

if (orderModal && orderDetailButtons.length) {
    orderDetailButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            orderModal.classList.add('show');
        });
    });

    if (orderModalClose) {
        orderModalClose.addEventListener('click', closeOrderModal);
    }

    if (orderModalBackdrop) {
        orderModalBackdrop.addEventListener('click', closeOrderModal);
    }
}

/* ------------------------------------------------------ */
/*                    İSTATİSTİK GÜNCELLEME               */
/* ------------------------------------------------------ */

function updateStats() {
    const orders = JSON.parse(localStorage.getItem('orders')) || [];

    const totalOrdersEl = document.getElementById('totalOrders');
    const totalSpentEl = document.getElementById('totalSpent');

    if (totalOrdersEl) {
        totalOrdersEl.textContent = orders.length;
    }

    if (totalSpentEl) {
        let totalSpent = 0;
        orders.forEach(order => {
            const amount = parseInt(order.total?.replace(/[^0-9]/g, '') || 0);
            totalSpent += amount;
        });
        totalSpentEl.textContent = totalSpent.toLocaleString('tr-TR') + ' ₺';
    }
}

// Hesabım sayfasında istatistikleri güncelle
if (document.querySelector('.stats-wrapper')) {
    updateStats();
}

/* ------------------------------------------------------ */
/*                    ÜRÜN FİLTRELEME                      */
/* ------------------------------------------------------ */

// Ürün kategorilerini filtrele
function filterProducts(category) {
    // Global değişkeni güncelle
    if (typeof currentCategory !== 'undefined') {
        currentCategory = category;
    }

    // Aktif tab'ı güncelle
    document.querySelectorAll('.category-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`[data-category="${category}"]`).classList.add('active');

    // renderProducts fonksiyonu varsa onu kullan (inline script'ten)
    if (typeof renderProducts === 'function') {
        renderProducts(category);
        return;
    }

    // Yoksa eski yöntemle filtrele
    const productCards = document.querySelectorAll('.cake-card');

    productCards.forEach(card => {
        const productCategory = card.dataset.category;

        if (category === 'cakes') {
            // Pastalar kategorisi
            if (productCategory === 'cakes') {
                card.style.display = 'block';
            } else {
                card.style.display = 'none';
            }
        } else if (category === 'serbetli') {
            // Şerbetli Tatlılar kategorisi
            if (productCategory === 'serbetli') {
                card.style.display = 'block';
            } else {
                card.style.display = 'none';
            }
        } else if (category === 'cookies') {
            // Kurabiyeler kategorisi
            if (productCategory === 'cookies') {
                card.style.display = 'block';
            } else {
                card.style.display = 'none';
            }
        } else if (category === 'ekler') {
            // Ekler kategorisi
            if (productCategory === 'ekler') {
                card.style.display = 'block';
            } else {
                card.style.display = 'none';
            }
        }
    });
}