
const fs = require('fs');

// Config
const MONTHS_BACK = 6;
const ORDERS_PER_DAY_MIN = 0; // Some days might have 0 orders
const ORDERS_PER_DAY_MAX = 2; // Max 2 orders as requested
const CUSTOMER_IDS = [10, 49];
const PRODUCT_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14]; // Updated to valid IDs (11, 12 missing)

function randomDate(start, end) {
    return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

let sql = "/* Geçmiş Online Sipariş Verileri (Son 6 Ay) */\n";
let siparisIdCounter = 10000;

const startDate = new Date();
startDate.setMonth(startDate.getMonth() - MONTHS_BACK);
const endDate = new Date();

// Loop through days
for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {

    // 1. ONLINE SİPARİŞLER
    const dailyOrders = randomInt(ORDERS_PER_DAY_MIN, ORDERS_PER_DAY_MAX);

    for (let i = 0; i < dailyOrders; i++) {
        siparisIdCounter++;
        const musteriId = CUSTOMER_IDS[randomInt(0, CUSTOMER_IDS.length - 1)];
        const totalAmount = randomInt(200, 1500);
        const orderDate = new Date(d);
        orderDate.setHours(randomInt(9, 22), randomInt(0, 59));

        const dateStr = orderDate.toISOString().slice(0, 19).replace('T', ' ');

        // Sipariş Ekle - Hepsi teslim edildi
        sql += `INSERT INTO siparisler(siparis_id, musteri_id, toplam_tutar, odeme_durumu, durum, tarih, odeme_yontemi, teslimat_adresi) VALUES(${siparisIdCounter}, ${musteriId}, ${totalAmount}, 'odendi', 'teslim-edildi', '${dateStr}', 'kredi_karti', 'Test Adresi Istanbul'); \n`;

        // Sipariş Detay Ekle (1-2 ürün)
        const itemCount = randomInt(1, 2);
        for (let j = 0; j < itemCount; j++) {
            const urunId = PRODUCT_IDS[randomInt(0, PRODUCT_IDS.length - 1)];
            const price = randomInt(50, 400);
            // varyasyon_id 1 is assumed valid.
            sql += `INSERT INTO siparis_detay(siparis_id, urun_id, adet, birim_fiyat, varyasyon_id) VALUES(${siparisIdCounter}, ${urunId}, 1, ${price}, 1); \n`;
        }
    }

    // 2. KAFE SATIŞLARI (Online siparişe paralel olarak biraz düşürüldü)
    const cafeSales = randomInt(3, 8);
    for (let k = 0; k < cafeSales; k++) {
        const urunId = PRODUCT_IDS[randomInt(0, PRODUCT_IDS.length - 1)];
        const quantity = randomInt(1, 3);
        const price = randomInt(50, 200);
        const total = quantity * price;
        const saleDate = new Date(d);
        saleDate.setHours(randomInt(8, 23), randomInt(0, 59));
        const dateStr = saleDate.toISOString().slice(0, 19).replace('T', ' ');

        // Removed odeme_yontemi
        sql += `INSERT INTO kafe_satislari(urun_id, miktar, satis_fiyati, toplam_tutar, satis_tarihi) VALUES(${urunId}, ${quantity}, ${price}, ${total}, '${dateStr}'); \n`;
    }
}

fs.writeFileSync('gecmis_veriler.sql', sql);
console.log("SQL generated.");
