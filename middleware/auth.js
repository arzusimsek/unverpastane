// Admin kontrolü middleware
function requireAdmin(req, res, next) {
    console.log('🔍 requireAdmin middleware çağrıldı');
    console.log('   - Session:', req.session ? 'var' : 'yok');
    console.log('   - Role:', req.session?.role);
    console.log('   - Request URL:', req.url);
    console.log('   - Request Method:', req.method);
    
    if (req.session && req.session.role === 'admin') {
        console.log('✅ Admin yetkisi onaylandı');
        return next();
    }
    
    console.log('❌ Admin yetkisi reddedildi');
    
    // API endpoint'leri için JSON response, sayfa istekleri için redirect
    if (req.url.startsWith('/admin/siparis/') || req.url.startsWith('/api/')) {
        return res.status(401).json({ 
            success: false, 
            message: 'Yetkisiz erişim - Admin girişi gerekli' 
        });
    }
    
    res.redirect('/giris');
}

// Müşteri kontrolü middleware
function requireCustomer(req, res, next) {
    if (req.session && req.session.role === 'musteri') {
        return next();
    }
    res.redirect('/giris');
}

// Giriş yapmış kullanıcı kontrolü
function requireAuth(req, res, next) {
    if (req.session && (req.session.role === 'admin' || req.session.role === 'musteri')) {
        return next();
    }
    res.redirect('/giris');
}

module.exports = {
    requireAdmin,
    requireCustomer,
    requireAuth
};

