const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const { runQuery, getQuery, allQuery } = require('./database');

const app = express();
const PORT = 3001;

const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, `product-${uniqueSuffix}${ext}`);
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('只支持图片文件'));
        }
    }
});

const reviewMediaUpload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => {
            cb(null, uploadDir);
        },
        filename: (req, file, cb) => {
            const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
            const ext = path.extname(file.originalname);
            cb(null, `review-${uniqueSuffix}${ext}`);
        }
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp|mp4|mov|avi|webm/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = /image\/(jpeg|png|gif|webp)|video\/(mp4|mov|avi|webm)/.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('只支持图片和视频文件'));
        }
    }
});

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

app.use(session({
    secret: 'ecommerce-secret-key-2024',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

app.use(express.static(path.join(__dirname, 'public')));

function isAuthenticated(req, res, next) {
    if (req.session && req.session.userId) {
        return next();
    }
    res.status(401).json({ error: '请先登录' });
}

function isAdmin(req, res, next) {
    if (req.session && req.session.isAdmin) {
        return next();
    }
    res.status(403).json({ error: '需要管理员权限' });
}

async function isSeller(req, res, next) {
    if (!req.session || !req.session.userId) {
        return res.status(401).json({ error: '请先登录' });
    }
    
    try {
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        const isSellerFlag = user && (user.is_seller === 1 || user.is_seller === '1' || user.is_seller === true);
        const hasShop = user && user.shop_id !== null && user.shop_id !== undefined;
        
        if (isSellerFlag && hasShop) {
            req.session.shopId = user.shop_id;
            req.shopId = user.shop_id;
            return next();
        }
        res.status(403).json({ error: '需要商家权限' });
    } catch (error) {
        res.status(500).json({ error: '验证商家权限失败' });
    }
}

app.post('/api/register', async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ error: '用户名和密码不能为空' });
    }

    try {
        const hashedPassword = bcrypt.hashSync(password, 10);
        await runQuery(`
            INSERT INTO users (username, password, balance, is_admin)
            VALUES (?, ?, 0, 0)
        `, [username, hashedPassword]);

        res.json({ success: true, message: '注册成功' });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '用户名已存在' });
        } else {
            res.status(500).json({ error: '注册失败' });
        }
    }
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ error: '用户名和密码不能为空' });
    }

    try {
        const user = await getQuery('SELECT * FROM users WHERE username = ?', [username]);
        
        if (!user || !bcrypt.compareSync(password, user.password)) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }

        req.session.userId = user.id;
        req.session.username = user.username;
        req.session.isAdmin = user.is_admin === 1;

        res.json({
            success: true,
            user: {
                id: user.id,
                username: user.username,
                balance: user.balance,
                is_admin: user.is_admin === 1,
                is_seller: user.is_seller === 1,
                shop_id: user.shop_id
            }
        });
    } catch (error) {
        res.status(500).json({ error: '登录失败' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

app.get('/api/user', isAuthenticated, async (req, res) => {
    try {
        const user = await getQuery('SELECT id, username, balance, is_admin, is_seller, shop_id FROM users WHERE id = ?', [req.session.userId]);
        if (user) {
            res.json({
                ...user,
                is_admin: user.is_admin === 1,
                is_seller: user.is_seller === 1
            });
        } else {
            res.status(404).json({ error: '用户不存在' });
        }
    } catch (error) {
        res.status(500).json({ error: '获取用户信息失败' });
    }
});

app.post('/api/recharge', isAuthenticated, async (req, res) => {
    const { amount } = req.body;
    
    if (!amount || amount <= 0) {
        return res.status(400).json({ error: '充值金额必须大于0' });
    }

    try {
        await runQuery('UPDATE users SET balance = balance + ? WHERE id = ?', [amount, req.session.userId]);
        const user = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
        res.json({ success: true, new_balance: user.balance });
    } catch (error) {
        res.status(500).json({ error: '充值失败' });
    }
});

app.get('/api/products', async (req, res) => {
    try {
        const products = await allQuery(`
            SELECT p.*, 
                   s.name as shop_name, 
                   s.id as shop_id,
                   CASE WHEN s.id = 0 THEN 1 ELSE 0 END as is_official
            FROM products p
            LEFT JOIN shops s ON p.shop_id = s.id
            ORDER BY s.id = 0 DESC, p.created_at DESC
        `);
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.get('/api/products/:id', async (req, res) => {
    try {
        const product = await getQuery(`
            SELECT p.*, 
                   s.name as shop_name, 
                   s.id as shop_id,
                   CASE WHEN s.id = 0 THEN 1 ELSE 0 END as is_official
            FROM products p
            LEFT JOIN shops s ON p.shop_id = s.id
            WHERE p.id = ?
        `, [req.params.id]);
        if (product) {
            res.json(product);
        } else {
            res.status(404).json({ error: '商品不存在' });
        }
    } catch (error) {
        res.status(500).json({ error: '获取商品详情失败' });
    }
});

app.post('/api/products', isAdmin, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description } = req.body;
    
    if (!name || !price || price <= 0) {
        return res.status(400).json({ error: '商品名称和有效价格是必填项' });
    }

    try {
        const user = await getQuery('SELECT shop_id FROM users WHERE id = ?', [req.session.userId]);
        const shopId = user && user.shop_id !== null ? user.shop_id : 0;
        
        let imagePath = image_url || '';
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        const result = await runQuery(`
            INSERT INTO products (name, image, stock, price, description, shop_id)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [name, imagePath, parseInt(stock) || 0, parseFloat(price), description || '', shopId]);

        res.json({ success: true, product_id: result.lastID });
    } catch (error) {
        res.status(500).json({ error: '添加商品失败' });
    }
});

app.put('/api/products/:id', isAdmin, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description } = req.body;
    const productId = req.params.id;

    try {
        const existingProduct = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
        if (!existingProduct) {
            return res.status(404).json({ error: '商品不存在' });
        }

        let imagePath = existingProduct.image;
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        } else if (image_url !== undefined) {
            imagePath = image_url;
        }

        await runQuery(`
            UPDATE products 
            SET name = ?, image = ?, stock = ?, price = ?, description = ?
            WHERE id = ?
        `, [
            name || existingProduct.name,
            imagePath,
            stock !== undefined ? parseInt(stock) : existingProduct.stock,
            price !== undefined ? parseFloat(price) : existingProduct.price,
            description !== undefined ? description : existingProduct.description,
            productId
        ]);

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '更新商品失败' });
    }
});

app.delete('/api/products/:id', isAdmin, async (req, res) => {
    const productId = req.params.id;
    
    try {
        const result = await runQuery('DELETE FROM products WHERE id = ?', [productId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '商品不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除商品失败' });
    }
});

app.get('/api/orders', isAuthenticated, async (req, res) => {
    try {
        const { status } = req.query;
        
        let sql = `
            SELECT o.*, p.name as product_name, p.image as product_image, p.price as product_price,
                   u.username as user_name, s.name as shop_name
            FROM orders o
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
            LEFT JOIN shops s ON o.shop_id = s.id
            WHERE o.user_id = ?
        `;
        let params = [req.session.userId];

        if (status) {
            sql += ' AND o.status = ?';
            params.push(status);
        }
        
        sql += ' ORDER BY o.created_at DESC';

        const orders = await allQuery(sql, params);
        res.json(orders);
    } catch (error) {
        console.error('Get orders error:', error);
        res.status(500).json({ error: '获取订单列表失败' });
    }
});

app.post('/api/orders/:id/ship', isSeller, async (req, res) => {
    const orderId = req.params.id;
    const { shipping_company, tracking_number } = req.body;

    if (!shipping_company || !tracking_number) {
        return res.status(400).json({ error: '物流公司和物流单号是必填项' });
    }

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.shop_id = ?
        `, [orderId, req.shopId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'paid') {
            return res.status(400).json({ error: '只有已付款的订单才能发货' });
        }

        await runQuery(`
            UPDATE orders 
            SET status = 'shipped', 
                shipping_company = ?, 
                tracking_number = ?, 
                shipped_at = datetime('now'),
                updated_at = datetime('now')
            WHERE id = ? AND shop_id = ?
        `, [shipping_company, tracking_number, orderId, req.shopId]);

        res.json({ success: true, message: '发货成功' });
    } catch (error) {
        console.error('Ship order error:', error);
        res.status(500).json({ error: '发货失败' });
    }
});

app.post('/api/orders/:id/confirm-receive', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'shipped') {
            return res.status(400).json({ error: '只有已发货的订单才能确认收货' });
        }

        await runQuery(`
            UPDATE orders 
            SET status = 'delivered', 
                delivered_at = datetime('now'),
                updated_at = datetime('now')
            WHERE id = ?
        `, [orderId]);

        res.json({ success: true, message: '确认收货成功' });
    } catch (error) {
        console.error('Confirm receive error:', error);
        res.status(500).json({ error: '确认收货失败' });
    }
});

app.post('/api/orders/:id/apply-refund', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    const { refund_reason, return_logistics_company, return_tracking_number } = req.body;

    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        const validStatuses = ['paid', 'shipped'];
        if (!validStatuses.includes(order.status)) {
            return res.status(400).json({ error: '该订单状态不支持退款' });
        }

        if (order.status === 'shipped' && (!return_logistics_company || !return_tracking_number)) {
            return res.status(400).json({ error: '已发货订单退款需要填写退货物流信息' });
        }

        if (order.status === 'paid') {
            await runQuery('BEGIN TRANSACTION');
            try {
                await runQuery(`
                    UPDATE orders 
                    SET status = 'refunded', 
                        refund_reason = ?,
                        refunded_at = datetime('now'),
                        updated_at = datetime('now')
                    WHERE id = ?
                `, [refund_reason || '', orderId]);

                await runQuery(`
                    UPDATE products SET stock = stock + ? WHERE id = ?
                `, [order.quantity, order.product_id]);

                await runQuery(`
                    UPDATE users SET balance = balance + ? WHERE id = ?
                `, [order.total_price, req.session.userId]);

                await runQuery('COMMIT');
                res.json({ success: true, message: '退款成功，款项已退回账户', immediately_refunded: true });
            } catch (error) {
                await runQuery('ROLLBACK');
                throw error;
            }
        } else {
            await runQuery(`
                UPDATE orders 
                SET status = 'refunding', 
                    refund_reason = ?,
                    return_logistics_company = ?,
                    return_tracking_number = ?,
                    updated_at = datetime('now')
                WHERE id = ?
            `, [refund_reason || '', return_logistics_company || null, return_tracking_number || null, orderId]);

            res.json({ success: true, message: '已提交退款申请，等待审核', immediately_refunded: false });
        }
    } catch (error) {
        console.error('Apply refund error:', error);
        res.status(500).json({ error: '申请退款失败' });
    }
});

app.post('/api/orders/:id/approve-refund', isSeller, async (req, res) => {
    const orderId = req.params.id;

    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ? AND o.shop_id = ?
        `, [orderId, req.shopId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'refunding') {
            return res.status(400).json({ error: '该订单不在退款中状态' });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery(`
                UPDATE orders 
                SET status = 'refunded', 
                    refunded_at = datetime('now'),
                    updated_at = datetime('now')
                WHERE id = ? AND shop_id = ?
            `, [orderId, req.shopId]);

            await runQuery(`
                UPDATE products SET stock = stock + ? WHERE id = ?
            `, [order.quantity, order.product_id]);

            await runQuery(`
                UPDATE users SET balance = balance + ? WHERE id = ?
            `, [order.total_price, order.user_id]);

            await runQuery('COMMIT');

            res.json({ success: true, message: '退款审核通过，已退款' });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Approve refund error:', error);
        res.status(500).json({ error: '审核退款失败' });
    }
});

app.post('/api/orders/:id/reject-refund', isSeller, async (req, res) => {
    const orderId = req.params.id;
    const { reject_reason } = req.body;

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.shop_id = ?
        `, [orderId, req.shopId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'refunding') {
            return res.status(400).json({ error: '该订单不在退款中状态' });
        }

        let previousStatus = 'paid';
        if (order.shipped_at) {
            previousStatus = 'shipped';
        }

        await runQuery(`
            UPDATE orders 
            SET status = ?, 
                refund_reason = ?,
                updated_at = datetime('now')
            WHERE id = ? AND shop_id = ?
        `, [previousStatus, reject_reason || '退款申请被拒绝', orderId, req.shopId]);

        res.json({ success: true, message: '已拒绝退款申请' });
    } catch (error) {
        console.error('Reject refund error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.post('/api/orders/create', isAuthenticated, async (req, res) => {
    const { product_id, quantity, coupon_id } = req.body;
    
    if (!product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '商品ID和数量是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (product.stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        let totalPrice = product.price * quantity;
        let discountAmount = 0;
        let validCouponId = null;

        if (coupon_id) {
            const userCoupon = await getQuery(`
                SELECT uc.*, c.*
                FROM user_coupons uc
                JOIN coupons c ON uc.coupon_id = c.id
                WHERE uc.id = ? AND uc.user_id = ? AND uc.status = 'unused'
            `, [coupon_id, req.session.userId]);

            if (userCoupon) {
                const shopId = product.shop_id || 0;
                if (userCoupon.shop_id === 0 || userCoupon.shop_id === shopId) {
                    if (totalPrice >= (userCoupon.min_order_amount || 0)) {
                        if (userCoupon.discount_type === 'fixed') {
                            discountAmount = Math.min(userCoupon.discount_value, totalPrice);
                        } else if (userCoupon.discount_type === 'percent') {
                            discountAmount = totalPrice * (userCoupon.discount_value / 100);
                            discountAmount = Math.min(discountAmount, totalPrice);
                        }
                        validCouponId = userCoupon.coupon_id;
                    }
                }
            }
        }

        const finalPrice = Math.max(0, totalPrice - discountAmount);

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, quantity, total_price, shop_id, coupon_id, discount_amount, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'unpaid')
        `, [req.session.userId, product_id, quantity, finalPrice, product.shop_id || 0, validCouponId, discountAmount]);

        const order = await getQuery(`
            SELECT o.*, s.name as shop_name
            FROM orders o
            LEFT JOIN shops s ON o.shop_id = s.id
            WHERE o.id = ?
        `, [result.lastID]);

        res.json({ 
            success: true, 
            order: order,
            original_price: totalPrice,
            discount_amount: discountAmount
        });
    } catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({ error: '创建订单失败' });
    }
});

app.post('/api/orders/:id/pay', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    const { address_id } = req.body;
    
    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock, c.id as coupon_id
            FROM orders o
            JOIN products p ON o.product_id = p.id
            LEFT JOIN user_coupons uc ON o.coupon_id = uc.coupon_id AND uc.user_id = o.user_id AND uc.status = 'unused'
            LEFT JOIN coupons c ON o.coupon_id = c.id
            WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status === 'paid') {
            return res.status(400).json({ error: '订单已付款' });
        }

        if (order.product_stock < order.quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        let address = null;
        let shippingFee = 0;
        
        if (address_id) {
            address = await getQuery(
                'SELECT * FROM addresses WHERE id = ? AND user_id = ?',
                [address_id, req.session.userId]
            );
            
            if (!address) {
                return res.status(400).json({ error: '请选择有效的收货地址' });
            }
            
            if (address.province === '新疆维吾尔自治区' || address.province === '西藏自治区' ||
                address.province === '新疆' || address.province === '西藏') {
                shippingFee = 10;
            } else {
                shippingFee = 5;
            }
        }

        const totalAmount = order.total_price + shippingFee;
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < totalAmount) {
            return res.status(400).json({ 
                error: '余额不足',
                required: totalAmount,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalAmount, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            
            if (address) {
                await runQuery(`
                    UPDATE orders 
                    SET status = ?, 
                        paid_at = datetime('now'),
                        address_name = ?,
                        address_phone = ?,
                        address_province = ?,
                        address_city = ?,
                        address_district = ?,
                        address_detail = ?,
                        shipping_fee = ?
                    WHERE id = ?
                `, ['paid', address.name, address.phone, address.province, address.city, address.district, address.detail_address, shippingFee, orderId]);
                
                await runQuery(
                    'UPDATE addresses SET last_used_at = datetime("now") WHERE id = ?',
                    [address_id]
                );
            } else {
                await runQuery(`UPDATE orders SET status = ?, paid_at = datetime('now') WHERE id = ?`, ['paid', orderId]);
            }

            if (order.coupon_id) {
                await runQuery(`
                    UPDATE user_coupons 
                    SET status = 'used', used_at = datetime('now'), order_id = ?
                    WHERE user_id = ? AND coupon_id = ? AND status = 'unused'
                `, [orderId, req.session.userId, order.coupon_id]);
            }

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                shipping_fee: shippingFee
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Pay order error:', error);
        res.status(500).json({ error: '付款失败' });
    }
});

app.post('/api/purchase', isAuthenticated, async (req, res) => {
    const { product_id, quantity } = req.body;
    
    if (!product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '商品ID和数量是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (product.stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const totalPrice = product.price * quantity;
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < totalPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: totalPrice,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalPrice, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [quantity, product_id]);
            const result = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                VALUES (?, ?, ?, ?, 'paid')
            `, [req.session.userId, product_id, quantity, totalPrice]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: result.lastID,
                new_balance: updatedUser.balance
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        res.status(500).json({ error: '购买失败' });
    }
});

app.get('/api/cart', async (req, res) => {
    try {
        let cartItems;
        
        if (req.session && req.session.userId) {
            cartItems = await allQuery(`
                SELECT c.*, p.name, p.image, p.price, p.stock
                FROM cart c
                JOIN products p ON c.product_id = p.id
                WHERE c.user_id = ?
                ORDER BY c.created_at DESC
            `, [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            cartItems = await allQuery(`
                SELECT c.*, p.name, p.image, p.price, p.stock
                FROM cart c
                JOIN products p ON c.product_id = p.id
                WHERE c.session_id = ?
                ORDER BY c.created_at DESC
            `, [req.session.sessionId]);
        } else {
            cartItems = [];
        }

        const inStock = cartItems.filter(item => item.stock > 0);
        const outOfStock = cartItems.filter(item => item.stock <= 0);

        res.json({
            inStock,
            outOfStock,
            total: cartItems.length
        });
    } catch (error) {
        console.error('Get cart error:', error);
        res.status(500).json({ error: '获取购物车失败' });
    }
});

app.post('/api/cart/add', async (req, res) => {
    const { product_id, quantity } = req.body;
    const qty = parseInt(quantity) || 1;

    if (!product_id) {
        return res.status(400).json({ error: '商品ID不能为空' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (!req.session.sessionId) {
            req.session.sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        }

        let currentCartCount = 0;
        if (req.session && req.session.userId) {
            const countResult = await getQuery('SELECT COUNT(*) as count FROM cart WHERE user_id = ?', [req.session.userId]);
            currentCartCount = countResult.count;
        } else {
            const countResult = await getQuery('SELECT COUNT(*) as count FROM cart WHERE session_id = ?', [req.session.sessionId]);
            currentCartCount = countResult.count;
        }

        if (currentCartCount >= 10) {
            return res.status(400).json({ error: '购物车最多只能添加10个商品' });
        }

        if (req.session && req.session.userId) {
            const existingItem = await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ?', [req.session.userId, product_id]);
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE user_id = ? AND product_id = ?', [qty, req.session.userId, product_id]);
            } else {
                await runQuery('INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)', [req.session.userId, product_id, qty]);
            }
        } else {
            const existingItem = await getQuery('SELECT * FROM cart WHERE session_id = ? AND product_id = ?', [req.session.sessionId, product_id]);
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE session_id = ? AND product_id = ?', [qty, req.session.sessionId, product_id]);
            } else {
                await runQuery('INSERT INTO cart (session_id, product_id, quantity) VALUES (?, ?, ?)', [req.session.sessionId, product_id, qty]);
            }
        }

        res.json({ success: true, message: '已添加到购物车' });
    } catch (error) {
        console.error('Add to cart error:', error);
        res.status(500).json({ error: '添加购物车失败' });
    }
});

app.put('/api/cart/update/:id', async (req, res) => {
    const { id } = req.params;
    const { quantity } = req.body;
    const qty = parseInt(quantity);

    if (!qty || qty < 1) {
        return res.status(400).json({ error: '数量必须大于0' });
    }

    try {
        let result;
        if (req.session && req.session.userId) {
            result = await runQuery('UPDATE cart SET quantity = ? WHERE id = ? AND user_id = ?', [qty, id, req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            result = await runQuery('UPDATE cart SET quantity = ? WHERE id = ? AND session_id = ?', [qty, id, req.session.sessionId]);
        } else {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        if (result.changes === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Update cart error:', error);
        res.status(500).json({ error: '更新购物车失败' });
    }
});

app.delete('/api/cart/remove/:id', async (req, res) => {
    const { id } = req.params;

    try {
        let result;
        if (req.session && req.session.userId) {
            result = await runQuery('DELETE FROM cart WHERE id = ? AND user_id = ?', [id, req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            result = await runQuery('DELETE FROM cart WHERE id = ? AND session_id = ?', [id, req.session.sessionId]);
        } else {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        if (result.changes === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Remove from cart error:', error);
        res.status(500).json({ error: '删除购物车失败' });
    }
});

app.delete('/api/cart/clear', async (req, res) => {
    try {
        if (req.session && req.session.userId) {
            await runQuery('DELETE FROM cart WHERE user_id = ?', [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            await runQuery('DELETE FROM cart WHERE session_id = ?', [req.session.sessionId]);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Clear cart error:', error);
        res.status(500).json({ error: '清空购物车失败' });
    }
});

app.post('/api/cart/merge', isAuthenticated, async (req, res) => {
    try {
        if (!req.session.sessionId) {
            return res.json({ success: true, merged: 0 });
        }

        const sessionCartItems = await allQuery('SELECT * FROM cart WHERE session_id = ?', [req.session.sessionId]);
        
        let mergedCount = 0;
        for (const item of sessionCartItems) {
            const existingItem = await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ?', [req.session.userId, item.product_id]);
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE user_id = ? AND product_id = ?', [item.quantity, req.session.userId, item.product_id]);
            } else {
                await runQuery('INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)', [req.session.userId, item.product_id, item.quantity]);
            }
            mergedCount++;
        }

        await runQuery('DELETE FROM cart WHERE session_id = ?', [req.session.sessionId]);

        res.json({ success: true, merged: mergedCount });
    } catch (error) {
        console.error('Merge cart error:', error);
        res.status(500).json({ error: '合并购物车失败' });
    }
});

app.post('/api/cart/checkout', isAuthenticated, async (req, res) => {
    const { item_ids, coupon_id, address_id } = req.body;

    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0) {
        return res.status(400).json({ error: '请选择要结算的商品' });
    }

    try {
        let address = null;
        let shippingFee = 0;
        
        if (address_id) {
            address = await getQuery(
                'SELECT * FROM addresses WHERE id = ? AND user_id = ?',
                [address_id, req.session.userId]
            );
            
            if (!address) {
                return res.status(400).json({ error: '请选择有效的收货地址' });
            }
            
            if (address.province === '新疆维吾尔自治区' || address.province === '西藏自治区' ||
                address.province === '新疆' || address.province === '西藏') {
                shippingFee = 10;
            } else {
                shippingFee = 5;
            }
        }

        const cartItems = await allQuery(`
            SELECT c.*, p.name, p.image, p.price, p.stock, p.shop_id
            FROM cart c
            JOIN products p ON c.product_id = p.id
            WHERE c.id IN (${item_ids.map(() => '?').join(',')}) AND c.user_id = ?
        `, [...item_ids, req.session.userId]);

        if (cartItems.length === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        const outOfStockItems = cartItems.filter(item => item.stock <= 0);
        if (outOfStockItems.length > 0) {
            return res.status(400).json({ 
                error: '部分商品已无库存', 
                items: outOfStockItems.map(i => i.name) 
            });
        }

        const insufficientStock = cartItems.filter(item => item.quantity > item.stock);
        if (insufficientStock.length > 0) {
            return res.status(400).json({ 
                error: '部分商品库存不足', 
                items: insufficientStock.map(i => `${i.name} (当前库存: ${i.stock})`) 
            });
        }

        let productTotal = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemTotal = item.price * item.quantity;
            productTotal += itemTotal;
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                quantity: item.quantity,
                total_price: itemTotal,
                shop_id: item.shop_id
            });
        }

        const totalAmount = productTotal + shippingFee;
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < totalAmount) {
            return res.status(400).json({ 
                error: '余额不足',
                required: totalAmount,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const orderIds = [];
            for (const item of cartItems) {
                const itemTotal = item.price * item.quantity;
                const result = await runQuery(`
                    INSERT INTO orders (
                        user_id, product_id, quantity, total_price, status, shop_id,
                        address_name, address_phone, address_province, address_city, 
                        address_district, address_detail, shipping_fee
                    )
                    VALUES (?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    req.session.userId, item.product_id, item.quantity, itemTotal, item.shop_id || 0,
                    address ? address.name : null,
                    address ? address.phone : null,
                    address ? address.province : null,
                    address ? address.city : null,
                    address ? address.district : null,
                    address ? address.detail_address : null,
                    shippingFee
                ]);
                orderIds.push(result.lastID);

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
            }

            if (address) {
                await runQuery(
                    'UPDATE addresses SET last_used_at = datetime("now") WHERE id = ?',
                    [address_id]
                );
            }

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalAmount, req.session.userId]);

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, req.session.userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                total_price: totalAmount,
                shipping_fee: shippingFee,
                new_balance: updatedUser.balance,
                details: orderDetails
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Cart checkout error:', error);
        res.status(500).json({ error: error.message || '结算失败' });
    }
});

app.post('/api/seller/apply', isAuthenticated, async (req, res) => {
    const { shop_name, shop_description, contact_name, contact_phone, business_license } = req.body;
    
    if (!shop_name || !contact_name || !contact_phone) {
        return res.status(400).json({ error: '店铺名称、联系人姓名和电话是必填项' });
    }

    try {
        const existingApplication = await getQuery(`
            SELECT * FROM seller_applications WHERE user_id = ? AND status = 'pending'
        `, [req.session.userId]);
        
        if (existingApplication) {
            return res.status(400).json({ error: '您已有一个待审核的入驻申请' });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.is_seller === 1) {
            return res.status(400).json({ error: '您已经是商家' });
        }

        const result = await runQuery(`
            INSERT INTO seller_applications (user_id, shop_name, shop_description, contact_name, contact_phone, business_license)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [req.session.userId, shop_name, shop_description || '', contact_name, contact_phone, business_license || '']);

        res.json({ success: true, application_id: result.lastID, message: '入驻申请已提交，请等待审核' });
    } catch (error) {
        console.error('Apply seller error:', error);
        res.status(500).json({ error: '提交入驻申请失败' });
    }
});

app.get('/api/seller/application/status', isAuthenticated, async (req, res) => {
    try {
        const application = await getQuery(`
            SELECT * FROM seller_applications WHERE user_id = ? ORDER BY created_at DESC LIMIT 1
        `, [req.session.userId]);
        
        res.json({
            success: true,
            application: application || null
        });
    } catch (error) {
        res.status(500).json({ error: '获取申请状态失败' });
    }
});

app.get('/api/admin/seller-applications', isAdmin, async (req, res) => {
    try {
        const { status } = req.query;
        let sql = `
            SELECT sa.*, u.username as applicant_name
            FROM seller_applications sa
            JOIN users u ON sa.user_id = u.id
        `;
        let params = [];

        if (status) {
            sql += ' WHERE sa.status = ?';
            params = [status];
        }

        sql += ' ORDER BY sa.created_at DESC';

        const applications = await allQuery(sql, params);
        res.json(applications);
    } catch (error) {
        console.error('Get seller applications error:', error);
        res.status(500).json({ error: '获取商家申请列表失败' });
    }
});

app.post('/api/admin/seller-applications/:id/approve', isAdmin, async (req, res) => {
    const applicationId = req.params.id;

    try {
        const application = await getQuery(`
            SELECT * FROM seller_applications WHERE id = ? AND status = 'pending'
        `, [applicationId]);

        if (!application) {
            return res.status(404).json({ error: '申请不存在或已处理' });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const shopResult = await runQuery(`
                INSERT INTO shops (name, description, owner_id, status)
                VALUES (?, ?, ?, 'active')
            `, [application.shop_name, application.shop_description || '', application.user_id]);

            const shopId = shopResult.lastID;

            await runQuery(`
                UPDATE users SET is_seller = 1, shop_id = ? WHERE id = ?
            `, [shopId, application.user_id]);

            await runQuery(`
                UPDATE seller_applications 
                SET status = 'approved', reviewed_at = datetime('now')
                WHERE id = ?
            `, [applicationId]);

            await runQuery('COMMIT');

            res.json({ success: true, shop_id: shopId, message: '入驻申请已通过，店铺已创建' });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Approve seller application error:', error);
        res.status(500).json({ error: '审核失败' });
    }
});

app.post('/api/admin/seller-applications/:id/reject', isAdmin, async (req, res) => {
    const applicationId = req.params.id;
    const { review_comment } = req.body;

    try {
        const application = await getQuery(`
            SELECT * FROM seller_applications WHERE id = ? AND status = 'pending'
        `, [applicationId]);

        if (!application) {
            return res.status(404).json({ error: '申请不存在或已处理' });
        }

        await runQuery(`
            UPDATE seller_applications 
            SET status = 'rejected', review_comment = ?, reviewed_at = datetime('now')
            WHERE id = ?
        `, [review_comment || '入驻申请被拒绝', applicationId]);

        res.json({ success: true, message: '入驻申请已拒绝' });
    } catch (error) {
        console.error('Reject seller application error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.get('/api/seller/shop', isSeller, async (req, res) => {
    try {
        const shop = await getQuery(`
            SELECT s.*, u.username as owner_name
            FROM shops s
            JOIN users u ON s.owner_id = u.id
            WHERE s.id = ?
        `, [req.shopId]);

        res.json(shop);
    } catch (error) {
        console.error('Get seller shop error:', error);
        res.status(500).json({ error: '获取店铺信息失败' });
    }
});

app.put('/api/seller/shop', isSeller, async (req, res) => {
    const { name, logo, description } = req.body;

    try {
        const existingShop = await getQuery('SELECT * FROM shops WHERE id = ?', [req.shopId]);
        if (!existingShop) {
            return res.status(404).json({ error: '店铺不存在' });
        }

        await runQuery(`
            UPDATE shops 
            SET name = ?, logo = ?, description = ?
            WHERE id = ?
        `, [
            name || existingShop.name,
            logo !== undefined ? logo : existingShop.logo,
            description !== undefined ? description : existingShop.description,
            req.shopId
        ]);

        res.json({ success: true, message: '店铺信息已更新' });
    } catch (error) {
        console.error('Update shop error:', error);
        res.status(500).json({ error: '更新店铺信息失败' });
    }
});

app.get('/api/seller/products', isSeller, async (req, res) => {
    try {
        const products = await allQuery(`
            SELECT * FROM products WHERE shop_id = ? ORDER BY created_at DESC
        `, [req.shopId]);
        res.json(products);
    } catch (error) {
        console.error('Get seller products error:', error);
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.post('/api/seller/products', isSeller, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description } = req.body;
    
    if (!name || !price || price <= 0) {
        return res.status(400).json({ error: '商品名称和有效价格是必填项' });
    }

    try {
        let imagePath = image_url || '';
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        const result = await runQuery(`
            INSERT INTO products (name, image, stock, price, description, shop_id)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [name, imagePath, parseInt(stock) || 0, parseFloat(price), description || '', req.shopId]);

        res.json({ success: true, product_id: result.lastID });
    } catch (error) {
        console.error('Add seller product error:', error);
        res.status(500).json({ error: '添加商品失败' });
    }
});

app.put('/api/seller/products/:id', isSeller, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description } = req.body;
    const productId = req.params.id;

    try {
        const existingProduct = await getQuery('SELECT * FROM products WHERE id = ? AND shop_id = ?', [productId, req.shopId]);
        if (!existingProduct) {
            return res.status(404).json({ error: '商品不存在' });
        }

        let imagePath = existingProduct.image;
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        } else if (image_url !== undefined) {
            imagePath = image_url;
        }

        await runQuery(`
            UPDATE products 
            SET name = ?, image = ?, stock = ?, price = ?, description = ?
            WHERE id = ? AND shop_id = ?
        `, [
            name || existingProduct.name,
            imagePath,
            stock !== undefined ? parseInt(stock) : existingProduct.stock,
            price !== undefined ? parseFloat(price) : existingProduct.price,
            description !== undefined ? description : existingProduct.description,
            productId,
            req.shopId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update seller product error:', error);
        res.status(500).json({ error: '更新商品失败' });
    }
});

app.delete('/api/seller/products/:id', isSeller, async (req, res) => {
    const productId = req.params.id;
    
    try {
        const result = await runQuery('DELETE FROM products WHERE id = ? AND shop_id = ?', [productId, req.shopId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '商品不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Delete seller product error:', error);
        res.status(500).json({ error: '删除商品失败' });
    }
});

app.get('/api/seller/orders', isSeller, async (req, res) => {
    try {
        const { status } = req.query;
        let sql = `
            SELECT o.*, p.name as product_name, p.image as product_image, p.price as product_price,
                   u.username as user_name, s.name as shop_name
            FROM orders o
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
            LEFT JOIN shops s ON o.shop_id = s.id
            WHERE o.shop_id = ?
        `;
        let params = [req.shopId];

        if (status) {
            sql += ' AND o.status = ?';
            params.push(status);
        }
        
        sql += ' ORDER BY o.created_at DESC';

        const orders = await allQuery(sql, params);
        res.json(orders);
    } catch (error) {
        console.error('Get seller orders error:', error);
        res.status(500).json({ error: '获取订单列表失败' });
    }
});

app.post('/api/seller/orders/:id/ship', isSeller, async (req, res) => {
    const orderId = req.params.id;
    const { shipping_company, tracking_number } = req.body;

    if (!shipping_company || !tracking_number) {
        return res.status(400).json({ error: '物流公司和物流单号是必填项' });
    }

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.shop_id = ?
        `, [orderId, req.shopId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'paid') {
            return res.status(400).json({ error: '只有已付款的订单才能发货' });
        }

        await runQuery(`
            UPDATE orders 
            SET status = 'shipped', 
                shipping_company = ?, 
                tracking_number = ?, 
                shipped_at = datetime('now'),
                updated_at = datetime('now')
            WHERE id = ? AND shop_id = ?
        `, [shipping_company, tracking_number, orderId, req.shopId]);

        res.json({ success: true, message: '发货成功' });
    } catch (error) {
        console.error('Ship order error:', error);
        res.status(500).json({ error: '发货失败' });
    }
});

app.post('/api/seller/orders/:id/approve-refund', isSeller, async (req, res) => {
    const orderId = req.params.id;

    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ? AND o.shop_id = ?
        `, [orderId, req.shopId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'refunding') {
            return res.status(400).json({ error: '该订单不在退款中状态' });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery(`
                UPDATE orders 
                SET status = 'refunded', 
                    refunded_at = datetime('now'),
                    updated_at = datetime('now')
                WHERE id = ? AND shop_id = ?
            `, [orderId, req.shopId]);

            await runQuery(`
                UPDATE products SET stock = stock + ? WHERE id = ?
            `, [order.quantity, order.product_id]);

            await runQuery(`
                UPDATE users SET balance = balance + ? WHERE id = ?
            `, [order.total_price, order.user_id]);

            await runQuery('COMMIT');

            res.json({ success: true, message: '退款审核通过，已退款' });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Approve refund error:', error);
        res.status(500).json({ error: '审核退款失败' });
    }
});

app.post('/api/seller/orders/:id/reject-refund', isSeller, async (req, res) => {
    const orderId = req.params.id;
    const { reject_reason } = req.body;

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.shop_id = ?
        `, [orderId, req.shopId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status !== 'refunding') {
            return res.status(400).json({ error: '该订单不在退款中状态' });
        }

        let previousStatus = 'paid';
        if (order.shipped_at) {
            previousStatus = 'shipped';
        }

        await runQuery(`
            UPDATE orders 
            SET status = ?, 
                refund_reason = ?,
                updated_at = datetime('now')
            WHERE id = ? AND shop_id = ?
        `, [previousStatus, reject_reason || '退款申请被拒绝', orderId, req.shopId]);

        res.json({ success: true, message: '已拒绝退款申请' });
    } catch (error) {
        console.error('Reject refund error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.get('/api/seller/coupons', isSeller, async (req, res) => {
    try {
        const coupons = await allQuery(`
            SELECT * FROM coupons WHERE shop_id = ? ORDER BY created_at DESC
        `, [req.shopId]);
        res.json(coupons);
    } catch (error) {
        console.error('Get seller coupons error:', error);
        res.status(500).json({ error: '获取优惠券列表失败' });
    }
});

function generateCouponCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';
    for (let i = 0; i < 8; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

app.post('/api/seller/coupons', isSeller, async (req, res) => {
    const { name, discount_type, discount_value, min_order_amount, total_quantity, valid_from, valid_to } = req.body;
    
    if (!name || !discount_value || discount_value <= 0) {
        return res.status(400).json({ error: '优惠券名称和面值是必填项' });
    }

    try {
        let code = generateCouponCode();
        let exists = await getQuery('SELECT * FROM coupons WHERE code = ?', [code]);
        while (exists) {
            code = generateCouponCode();
            exists = await getQuery('SELECT * FROM coupons WHERE code = ?', [code]);
        }

        const result = await runQuery(`
            INSERT INTO coupons (name, code, shop_id, discount_type, discount_value, min_order_amount, total_quantity, used_quantity, valid_from, valid_to, status, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'active', ?)
        `, [
            name, 
            code, 
            req.shopId, 
            discount_type || 'fixed', 
            parseFloat(discount_value), 
            parseFloat(min_order_amount) || 0, 
            parseInt(total_quantity) || 0,
            valid_from || null,
            valid_to || null,
            req.session.userId
        ]);

        res.json({ success: true, coupon_id: result.lastID, code });
    } catch (error) {
        console.error('Create coupon error:', error);
        res.status(500).json({ error: '创建优惠券失败' });
    }
});

app.put('/api/seller/coupons/:id', isSeller, async (req, res) => {
    const couponId = req.params.id;
    const { name, status, valid_from, valid_to } = req.body;

    try {
        const coupon = await getQuery('SELECT * FROM coupons WHERE id = ? AND shop_id = ?', [couponId, req.shopId]);
        if (!coupon) {
            return res.status(404).json({ error: '优惠券不存在' });
        }

        await runQuery(`
            UPDATE coupons 
            SET name = ?, status = ?, valid_from = ?, valid_to = ?
            WHERE id = ? AND shop_id = ?
        `, [
            name || coupon.name,
            status || coupon.status,
            valid_from !== undefined ? valid_from : coupon.valid_from,
            valid_to !== undefined ? valid_to : coupon.valid_to,
            couponId,
            req.shopId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update coupon error:', error);
        res.status(500).json({ error: '更新优惠券失败' });
    }
});

app.delete('/api/seller/coupons/:id', isSeller, async (req, res) => {
    const couponId = req.params.id;

    try {
        const result = await runQuery('DELETE FROM coupons WHERE id = ? AND shop_id = ?', [couponId, req.shopId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '优惠券不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Delete coupon error:', error);
        res.status(500).json({ error: '删除优惠券失败' });
    }
});

app.post('/api/admin/coupons/issue', isSeller, async (req, res) => {
    const { username, coupon_id } = req.body;

    if (!username || !coupon_id) {
        return res.status(400).json({ error: '用户名和优惠券ID是必填项' });
    }

    try {
        const user = await getQuery('SELECT * FROM users WHERE username = ?', [username]);
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const coupon = await getQuery('SELECT * FROM coupons WHERE id = ? AND shop_id = ?', [coupon_id, req.shopId]);
        if (!coupon) {
            return res.status(404).json({ error: '优惠券不存在或不属于您的店铺' });
        }

        const existingUserCoupon = await getQuery(`
            SELECT * FROM user_coupons WHERE user_id = ? AND coupon_id = ?
        `, [user.id, coupon_id]);

        if (existingUserCoupon) {
            return res.status(400).json({ error: '该用户已拥有此优惠券' });
        }

        if (coupon.total_quantity > 0 && coupon.used_quantity >= coupon.total_quantity) {
            return res.status(400).json({ error: '优惠券已发放完毕' });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery(`
                INSERT INTO user_coupons (user_id, coupon_id, status)
                VALUES (?, ?, 'unused')
            `, [user.id, coupon_id]);

            await runQuery(`
                UPDATE coupons SET used_quantity = used_quantity + 1 WHERE id = ?
            `, [coupon_id]);

            await runQuery('COMMIT');

            res.json({ success: true, message: '优惠券已发放' });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Issue coupon error:', error);
        res.status(500).json({ error: '发放优惠券失败' });
    }
});

app.get('/api/user/coupons', isAuthenticated, async (req, res) => {
    try {
        const { status } = req.query;
        let sql = `
            SELECT uc.*, c.*, s.name as shop_name
            FROM user_coupons uc
            JOIN coupons c ON uc.coupon_id = c.id
            LEFT JOIN shops s ON c.shop_id = s.id
            WHERE uc.user_id = ?
        `;
        let params = [req.session.userId];

        if (status) {
            sql += ' AND uc.status = ?';
            params.push(status);
        }

        sql += ' ORDER BY uc.received_at DESC';

        const userCoupons = await allQuery(sql, params);
        res.json(userCoupons);
    } catch (error) {
        console.error('Get user coupons error:', error);
        res.status(500).json({ error: '获取优惠券列表失败' });
    }
});

app.get('/api/products/:product_id/available-coupons', isAuthenticated, async (req, res) => {
    const productId = req.params.product_id;

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        const shopId = product.shop_id || 0;

        const availableCoupons = await allQuery(`
            SELECT uc.*, c.*, s.name as shop_name
            FROM user_coupons uc
            JOIN coupons c ON uc.coupon_id = c.id
            LEFT JOIN shops s ON c.shop_id = s.id
            WHERE uc.user_id = ? 
              AND uc.status = 'unused'
              AND c.status = 'active'
              AND (c.shop_id = 0 OR c.shop_id = ?)
              AND (c.valid_from IS NULL OR c.valid_from <= datetime('now'))
              AND (c.valid_to IS NULL OR c.valid_to >= datetime('now'))
        `, [req.session.userId, shopId]);

        res.json(availableCoupons);
    } catch (error) {
        console.error('Get available coupons error:', error);
        res.status(500).json({ error: '获取可用优惠券失败' });
    }
});

app.get('/api/shops/:id', async (req, res) => {
    const shopId = req.params.id;

    try {
        const shop = await getQuery(`
            SELECT s.*, u.username as owner_name
            FROM shops s
            LEFT JOIN users u ON s.owner_id = u.id
            WHERE s.id = ?
        `, [shopId]);

        if (!shop) {
            return res.status(404).json({ error: '店铺不存在' });
        }

        const products = await allQuery(`
            SELECT * FROM products WHERE shop_id = ? ORDER BY created_at DESC
        `, [shopId]);

        res.json({
            shop,
            products
        });
    } catch (error) {
        console.error('Get shop error:', error);
        res.status(500).json({ error: '获取店铺信息失败' });
    }
});

function getRatingType(rating) {
    if (rating >= 4) return 'good';
    if (rating >= 2) return 'medium';
    return 'poor';
}

app.post('/api/reviews', isAuthenticated, reviewMediaUpload.array('medias', 9), async (req, res) => {
    const { order_id, rating, content, is_anonymous } = req.body;
    
    if (!order_id || !rating) {
        return res.status(400).json({ error: '订单ID和评分是必填项' });
    }
    
    const ratingNum = parseInt(rating);
    if (ratingNum < 1 || ratingNum > 5) {
        return res.status(400).json({ error: '评分必须在1-5星之间' });
    }
    
    try {
        const order = await getQuery(`
            SELECT o.*, p.shop_id, p.id as product_id
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ? AND o.user_id = ?
        `, [order_id, req.session.userId]);
        
        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }
        
        if (order.status !== 'delivered') {
            return res.status(400).json({ error: '只有已完成的订单才能评价' });
        }
        
        if (order.has_reviewed === 1) {
            return res.status(400).json({ error: '该订单已评价过了' });
        }
        
        const ratingType = getRatingType(ratingNum);
        
        const isAnonymousVal = (is_anonymous === '1' || is_anonymous === 1 || is_anonymous === true) ? 1 : 0;
        
        await runQuery('BEGIN TRANSACTION');
        
        try {
            const result = await runQuery(`
                INSERT INTO reviews (order_id, user_id, product_id, shop_id, rating, rating_type, content, is_anonymous)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                order_id,
                req.session.userId,
                order.product_id,
                order.shop_id || 0,
                ratingNum,
                ratingType,
                content || '',
                isAnonymousVal
            ]);
            
            const reviewId = result.lastID;
            
            if (req.files && req.files.length > 0) {
                for (let i = 0; i < req.files.length; i++) {
                    const file = req.files[i];
                    const mediaType = file.mimetype.startsWith('image') ? 'image' : 'video';
                    const mediaUrl = `/uploads/${file.filename}`;
                    
                    await runQuery(`
                        INSERT INTO review_medias (review_id, media_type, media_url, media_order)
                        VALUES (?, ?, ?, ?)
                    `, [reviewId, mediaType, mediaUrl, i]);
                }
            }
            
            await runQuery(`
                UPDATE orders SET has_reviewed = 1 WHERE id = ?
            `, [order_id]);
            
            await runQuery('COMMIT');
            
            res.json({ success: true, review_id: reviewId, message: '评价提交成功' });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Submit review error:', error);
        res.status(500).json({ error: '提交评价失败' });
    }
});

app.get('/api/orders/:id/review-status', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    
    try {
        const order = await getQuery(`
            SELECT o.id, o.status, o.has_reviewed, o.has_additional_reviewed,
                   r.id as review_id, r.has_additional_review
            FROM orders o
            LEFT JOIN reviews r ON o.id = r.order_id
            WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);
        
        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }
        
        res.json({
            order_id: order.id,
            status: order.status,
            can_review: order.status === 'delivered' && order.has_reviewed !== 1,
            has_reviewed: order.has_reviewed === 1,
            review_id: order.review_id,
            can_additional_review: order.has_reviewed === 1 && order.has_additional_review !== 1,
            has_additional_review: order.has_additional_review === 1
        });
    } catch (error) {
        console.error('Get review status error:', error);
        res.status(500).json({ error: '获取评价状态失败' });
    }
});

app.post('/api/reviews/:id/additional', isAuthenticated, reviewMediaUpload.array('medias', 9), async (req, res) => {
    const reviewId = req.params.id;
    const { content, service_rating, logistics_rating } = req.body;
    
    if (!content || !content.trim()) {
        return res.status(400).json({ error: '追评内容是必填项' });
    }
    
    try {
        const review = await getQuery(`
            SELECT r.*
            FROM reviews r
            WHERE r.id = ? AND r.user_id = ?
        `, [reviewId, req.session.userId]);
        
        if (!review) {
            return res.status(404).json({ error: '评价不存在' });
        }
        
        if (review.has_additional_review === 1) {
            return res.status(400).json({ error: '该评价已追评过了' });
        }
        
        await runQuery('BEGIN TRANSACTION');
        
        try {
            const result = await runQuery(`
                INSERT INTO additional_reviews (review_id, user_id, content, service_rating, logistics_rating)
                VALUES (?, ?, ?, ?, ?)
            `, [
                reviewId,
                req.session.userId,
                content,
                service_rating ? parseInt(service_rating) : null,
                logistics_rating ? parseInt(logistics_rating) : null
            ]);
            
            const additionalReviewId = result.lastID;
            
            if (req.files && req.files.length > 0) {
                for (let i = 0; i < req.files.length; i++) {
                    const file = req.files[i];
                    const mediaType = file.mimetype.startsWith('image') ? 'image' : 'video';
                    const mediaUrl = `/uploads/${file.filename}`;
                    
                    await runQuery(`
                        INSERT INTO additional_review_medias (additional_review_id, media_type, media_url, media_order)
                        VALUES (?, ?, ?, ?)
                    `, [additionalReviewId, mediaType, mediaUrl, i]);
                }
            }
            
            await runQuery(`
                UPDATE reviews SET has_additional_review = 1 WHERE id = ?
            `, [reviewId]);
            
            await runQuery(`
                UPDATE orders SET has_additional_reviewed = 1 WHERE id = ?
            `, [review.order_id]);
            
            await runQuery('COMMIT');
            
            res.json({ 
                success: true, 
                additional_review_id: additionalReviewId, 
                message: '追评提交成功' 
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Submit additional review error:', error);
        res.status(500).json({ error: '提交追评失败' });
    }
});

app.get('/api/products/:id/reviews/stats', async (req, res) => {
    const productId = req.params.id;
    
    try {
        const stats = await getQuery(`
            SELECT 
                COUNT(*) as total_reviews,
                AVG(rating) as average_rating,
                SUM(CASE WHEN rating_type = 'good' THEN 1 ELSE 0 END) as good_count,
                SUM(CASE WHEN rating_type = 'medium' THEN 1 ELSE 0 END) as medium_count,
                SUM(CASE WHEN rating_type = 'poor' THEN 1 ELSE 0 END) as poor_count,
                SUM(CASE WHEN has_additional_review = 1 THEN 1 ELSE 0 END) as additional_count,
                SUM(CASE WHEN EXISTS (SELECT 1 FROM review_medias rm WHERE rm.review_id = r.id) THEN 1 ELSE 0 END) as with_media_count
            FROM reviews r
            WHERE r.product_id = ?
        `, [productId]);
        
        const total = stats.total_reviews || 0;
        
        res.json({
            total: total,
            avg_rating: stats.average_rating ? parseFloat(stats.average_rating.toFixed(1)) : 0,
            good_count: stats.good_count || 0,
            good_percent: total > 0 ? Math.round((stats.good_count / total) * 100) : 0,
            medium_count: stats.medium_count || 0,
            medium_percent: total > 0 ? Math.round((stats.medium_count / total) * 100) : 0,
            poor_count: stats.poor_count || 0,
            poor_percent: total > 0 ? Math.round((stats.poor_count / total) * 100) : 0,
            additional_count: stats.additional_count || 0,
            with_media_count: stats.with_media_count || 0
        });
    } catch (error) {
        console.error('Get review stats error:', error);
        res.status(500).json({ error: '获取评价统计失败' });
    }
});

app.get('/api/products/:id/reviews', async (req, res) => {
    const productId = req.params.id;
    const { rating_type, has_media, has_additional, page = 1, limit = 10 } = req.query;
    
    try {
        let sql = `
            SELECT 
                r.*,
                u.username,
                p.name as product_name,
                p.image as product_image,
                s.name as shop_name,
                ar.content as additional_content,
                ar.created_at as additional_created_at,
                ar.service_rating,
                ar.logistics_rating,
                sr.content as seller_reply,
                sr.created_at as seller_reply_at
            FROM reviews r
            JOIN users u ON r.user_id = u.id
            JOIN products p ON r.product_id = p.id
            LEFT JOIN shops s ON r.shop_id = s.id
            LEFT JOIN additional_reviews ar ON r.id = ar.review_id
            LEFT JOIN seller_replies sr ON r.id = sr.review_id
            WHERE r.product_id = ?
        `;
        let params = [productId];
        let countSql = `
            SELECT COUNT(*) as total
            FROM reviews r
            WHERE r.product_id = ?
        `;
        let countParams = [productId];
        
        if (rating_type && rating_type !== 'all') {
            sql += ' AND r.rating_type = ?';
            countSql += ' AND r.rating_type = ?';
            params.push(rating_type);
            countParams.push(rating_type);
        }
        
        if (has_media === 'true') {
            sql += ' AND EXISTS (SELECT 1 FROM review_medias rm WHERE rm.review_id = r.id)';
            countSql += ' AND EXISTS (SELECT 1 FROM review_medias rm WHERE rm.review_id = r.id)';
        }
        
        if (has_additional === 'true') {
            sql += ' AND r.has_additional_review = 1';
            countSql += ' AND r.has_additional_review = 1';
        }
        
        const countResult = await getQuery(countSql, countParams);
        const total = countResult.total || 0;
        
        sql += ' ORDER BY r.created_at DESC';
        
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const offset = (pageNum - 1) * limitNum;
        
        sql += ' LIMIT ? OFFSET ?';
        params.push(limitNum, offset);
        
        const reviews = await allQuery(sql, params);
        
        for (const review of reviews) {
            review.user_name = review.username;
            
            if (review.seller_reply) {
                review.seller_reply = {
                    content: review.seller_reply,
                    created_at: review.seller_reply_at
                };
            }
            
            if (review.additional_content) {
                review.additional_review = {
                    content: review.additional_content,
                    created_at: review.additional_created_at,
                    service_rating: review.service_rating,
                    logistics_rating: review.logistics_rating
                };
            }
            
            const medias = await allQuery(`
                SELECT * FROM review_medias WHERE review_id = ? ORDER BY media_order
            `, [review.id]);
            review.medias = medias;
            
            if (review.has_additional_review) {
                const additionalMedias = await allQuery(`
                    SELECT arm.*
                    FROM additional_review_medias arm
                    JOIN additional_reviews ar ON arm.additional_review_id = ar.id
                    WHERE ar.review_id = ?
                    ORDER BY arm.media_order
                `, [review.id]);
                if (review.additional_review) {
                    review.additional_review.medias = additionalMedias;
                }
            }
        }
        
        res.json({
            reviews,
            total,
            page: pageNum,
            limit: limitNum,
            total_pages: Math.ceil(total / limitNum)
        });
    } catch (error) {
        console.error('Get product reviews error:', error);
        res.status(500).json({ error: '获取商品评价失败' });
    }
});

app.get('/api/seller/reviews', isSeller, async (req, res) => {
    const { rating_type, has_media, has_additional, has_reply, keyword, page = 1, limit = 10 } = req.query;
    
    try {
        let sql = `
            SELECT 
                r.*,
                u.username,
                p.name as product_name,
                p.image as product_image,
                o.id as order_id,
                o.total_price as order_amount,
                ar.content as additional_content,
                ar.created_at as additional_created_at,
                ar.service_rating,
                ar.logistics_rating,
                sr.content as seller_reply,
                sr.created_at as seller_reply_at
            FROM reviews r
            JOIN users u ON r.user_id = u.id
            JOIN products p ON r.product_id = p.id
            JOIN orders o ON r.order_id = o.id
            LEFT JOIN additional_reviews ar ON r.id = ar.review_id
            LEFT JOIN seller_replies sr ON r.id = sr.review_id
            WHERE r.shop_id = ?
        `;
        let params = [req.shopId];
        let countSql = `
            SELECT COUNT(*) as total
            FROM reviews r
            WHERE r.shop_id = ?
        `;
        let countParams = [req.shopId];
        
        if (rating_type && rating_type !== 'all') {
            sql += ' AND r.rating_type = ?';
            countSql += ' AND r.rating_type = ?';
            params.push(rating_type);
            countParams.push(rating_type);
        }
        
        if (has_media === 'true') {
            sql += ' AND EXISTS (SELECT 1 FROM review_medias rm WHERE rm.review_id = r.id)';
            countSql += ' AND EXISTS (SELECT 1 FROM review_medias rm WHERE rm.review_id = r.id)';
        }
        
        if (has_additional === 'true') {
            sql += ' AND r.has_additional_review = 1';
            countSql += ' AND r.has_additional_review = 1';
        }
        
        if (has_reply === 'true') {
            sql += ' AND EXISTS (SELECT 1 FROM seller_replies sr WHERE sr.review_id = r.id)';
            countSql += ' AND EXISTS (SELECT 1 FROM seller_replies sr WHERE sr.review_id = r.id)';
        } else if (has_reply === 'false') {
            sql += ' AND NOT EXISTS (SELECT 1 FROM seller_replies sr WHERE sr.review_id = r.id)';
            countSql += ' AND NOT EXISTS (SELECT 1 FROM seller_replies sr WHERE sr.review_id = r.id)';
        }
        
        if (keyword) {
            const keywordParam = `%${keyword}%`;
            sql += ' AND (u.username LIKE ? OR p.name LIKE ? OR r.content LIKE ?)';
            countSql += ' AND (u.username LIKE ? OR p.name LIKE ? OR r.content LIKE ?)';
            params.push(keywordParam, keywordParam, keywordParam);
            countParams.push(keywordParam, keywordParam, keywordParam);
        }
        
        const countResult = await getQuery(countSql, countParams);
        const total = countResult.total || 0;
        
        sql += ' ORDER BY r.created_at DESC';
        
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const offset = (pageNum - 1) * limitNum;
        
        sql += ' LIMIT ? OFFSET ?';
        params.push(limitNum, offset);
        
        const reviews = await allQuery(sql, params);
        
        for (const review of reviews) {
            review.user_name = review.username;
            
            if (review.seller_reply) {
                review.seller_reply = {
                    content: review.seller_reply,
                    created_at: review.seller_reply_at
                };
            }
            
            if (review.additional_content) {
                review.additional_review = {
                    content: review.additional_content,
                    created_at: review.additional_created_at,
                    service_rating: review.service_rating,
                    logistics_rating: review.logistics_rating
                };
            }
            
            const medias = await allQuery(`
                SELECT * FROM review_medias WHERE review_id = ? ORDER BY media_order
            `, [review.id]);
            review.medias = medias;
            
            if (review.has_additional_review) {
                const additionalMedias = await allQuery(`
                    SELECT arm.*
                    FROM additional_review_medias arm
                    JOIN additional_reviews ar ON arm.additional_review_id = ar.id
                    WHERE ar.review_id = ?
                    ORDER BY arm.media_order
                `, [review.id]);
                if (review.additional_review) {
                    review.additional_review.medias = additionalMedias;
                }
            }
        }
        
        res.json({
            reviews,
            total,
            page: pageNum,
            limit: limitNum,
            total_pages: Math.ceil(total / limitNum)
        });
    } catch (error) {
        console.error('Get seller reviews error:', error);
        res.status(500).json({ error: '获取商家评价失败' });
    }
});

app.post('/api/seller/reviews/:id/reply', isSeller, async (req, res) => {
    const reviewId = req.params.id;
    const { content } = req.body;
    
    if (!content || !content.trim()) {
        return res.status(400).json({ error: '回复内容是必填项' });
    }
    
    try {
        const review = await getQuery(`
            SELECT r.* FROM reviews r WHERE r.id = ? AND r.shop_id = ?
        `, [reviewId, req.shopId]);
        
        if (!review) {
            return res.status(404).json({ error: '评价不存在或不属于您的店铺' });
        }
        
        const existingReply = await getQuery(`
            SELECT * FROM seller_replies WHERE review_id = ?
        `, [reviewId]);
        
        if (existingReply) {
            return res.status(400).json({ error: '该评价已回复过了' });
        }
        
        const result = await runQuery(`
            INSERT INTO seller_replies (review_id, shop_id, content)
            VALUES (?, ?, ?)
        `, [reviewId, req.shopId, content]);
        
        res.json({ 
            success: true, 
            reply_id: result.lastID, 
            message: '回复成功' 
        });
    } catch (error) {
        console.error('Reply review error:', error);
        res.status(500).json({ error: '回复评价失败' });
    }
});

app.get('/api/reviews/:id', async (req, res) => {
    const reviewId = req.params.id;
    
    try {
        const review = await getQuery(`
            SELECT 
                r.*,
                u.username,
                p.name as product_name,
                p.image as product_image,
                s.name as shop_name,
                ar.content as additional_content,
                ar.created_at as additional_created_at,
                ar.service_rating,
                ar.logistics_rating,
                sr.content as seller_reply,
                sr.created_at as seller_reply_at
            FROM reviews r
            JOIN users u ON r.user_id = u.id
            JOIN products p ON r.product_id = p.id
            LEFT JOIN shops s ON r.shop_id = s.id
            LEFT JOIN additional_reviews ar ON r.id = ar.review_id
            LEFT JOIN seller_replies sr ON r.id = sr.review_id
            WHERE r.id = ?
        `, [reviewId]);
        
        if (!review) {
            return res.status(404).json({ error: '评价不存在' });
        }
        
        review.user_name = review.username;
        
        if (review.seller_reply) {
            review.seller_reply = {
                content: review.seller_reply,
                created_at: review.seller_reply_at
            };
        }
        
        if (review.additional_content) {
            review.additional_review = {
                content: review.additional_content,
                created_at: review.additional_created_at,
                service_rating: review.service_rating,
                logistics_rating: review.logistics_rating
            };
        }
        
        const medias = await allQuery(`
            SELECT * FROM review_medias WHERE review_id = ? ORDER BY media_order
        `, [reviewId]);
        review.medias = medias;
        
        if (review.has_additional_review) {
            const additionalMedias = await allQuery(`
                SELECT arm.*
                FROM additional_review_medias arm
                JOIN additional_reviews ar ON arm.additional_review_id = ar.id
                WHERE ar.review_id = ?
                ORDER BY arm.media_order
            `, [reviewId]);
            if (review.additional_review) {
                review.additional_review.medias = additionalMedias;
            }
        }
        
        res.json(review);
    } catch (error) {
        console.error('Get review error:', error);
        res.status(500).json({ error: '获取评价详情失败' });
    }
});

app.get('/api/addresses', isAuthenticated, async (req, res) => {
    try {
        const addresses = await allQuery(`
            SELECT * FROM addresses 
            WHERE user_id = ? 
            ORDER BY is_default DESC, last_used_at DESC, created_at DESC
        `, [req.session.userId]);
        
        res.json(addresses);
    } catch (error) {
        console.error('Get addresses error:', error);
        res.status(500).json({ error: '获取地址列表失败' });
    }
});

app.get('/api/addresses/:id', isAuthenticated, async (req, res) => {
    try {
        const address = await getQuery(`
            SELECT * FROM addresses WHERE id = ? AND user_id = ?
        `, [req.params.id, req.session.userId]);
        
        if (!address) {
            return res.status(404).json({ error: '地址不存在' });
        }
        
        res.json(address);
    } catch (error) {
        console.error('Get address error:', error);
        res.status(500).json({ error: '获取地址详情失败' });
    }
});

app.post('/api/addresses', isAuthenticated, async (req, res) => {
    const { name, phone, province, city, district, detail_address, is_default } = req.body;
    
    if (!name || !phone || !province || !city || !district || !detail_address) {
        return res.status(400).json({ error: '请填写完整的收货地址信息' });
    }
    
    const phoneRegex = /^1[3-9]\d{9}$/;
    if (!phoneRegex.test(phone)) {
        return res.status(400).json({ error: '请输入正确的手机号码' });
    }
    
    try {
        await runQuery('BEGIN TRANSACTION');
        
        if (is_default === 1 || is_default === true) {
            await runQuery(`
                UPDATE addresses SET is_default = 0 WHERE user_id = ?
            `, [req.session.userId]);
        }
        
        const countResult = await getQuery(`
            SELECT COUNT(*) as count FROM addresses WHERE user_id = ?
        `, [req.session.userId]);
        
        const isFirstAddress = countResult.count === 0;
        const finalIsDefault = isFirstAddress ? 1 : (is_default ? 1 : 0);
        
        const result = await runQuery(`
            INSERT INTO addresses (user_id, name, phone, province, city, district, detail_address, is_default)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [req.session.userId, name, phone, province, city, district, detail_address, finalIsDefault]);
        
        await runQuery('COMMIT');
        
        res.json({ 
            success: true, 
            address_id: result.lastID,
            message: '地址添加成功'
        });
    } catch (error) {
        await runQuery('ROLLBACK');
        console.error('Add address error:', error);
        res.status(500).json({ error: '添加地址失败' });
    }
});

app.put('/api/addresses/:id', isAuthenticated, async (req, res) => {
    const { name, phone, province, city, district, detail_address, is_default } = req.body;
    const addressId = req.params.id;
    
    try {
        const existingAddress = await getQuery(`
            SELECT * FROM addresses WHERE id = ? AND user_id = ?
        `, [addressId, req.session.userId]);
        
        if (!existingAddress) {
            return res.status(404).json({ error: '地址不存在' });
        }
        
        if (phone) {
            const phoneRegex = /^1[3-9]\d{9}$/;
            if (!phoneRegex.test(phone)) {
                return res.status(400).json({ error: '请输入正确的手机号码' });
            }
        }
        
        await runQuery('BEGIN TRANSACTION');
        
        if (is_default === 1 || is_default === true) {
            await runQuery(`
                UPDATE addresses SET is_default = 0 WHERE user_id = ? AND id != ?
            `, [req.session.userId, addressId]);
        }
        
        await runQuery(`
            UPDATE addresses 
            SET name = ?, phone = ?, province = ?, city = ?, district = ?, detail_address = ?, is_default = ?, updated_at = datetime('now')
            WHERE id = ? AND user_id = ?
        `, [
            name || existingAddress.name,
            phone || existingAddress.phone,
            province || existingAddress.province,
            city || existingAddress.city,
            district || existingAddress.district,
            detail_address || existingAddress.detail_address,
            is_default !== undefined ? (is_default ? 1 : 0) : existingAddress.is_default,
            addressId,
            req.session.userId
        ]);
        
        await runQuery('COMMIT');
        
        res.json({ success: true, message: '地址更新成功' });
    } catch (error) {
        await runQuery('ROLLBACK');
        console.error('Update address error:', error);
        res.status(500).json({ error: '更新地址失败' });
    }
});

app.put('/api/addresses/:id/default', isAuthenticated, async (req, res) => {
    const addressId = req.params.id;
    
    try {
        const existingAddress = await getQuery(`
            SELECT * FROM addresses WHERE id = ? AND user_id = ?
        `, [addressId, req.session.userId]);
        
        if (!existingAddress) {
            return res.status(404).json({ error: '地址不存在' });
        }
        
        await runQuery('BEGIN TRANSACTION');
        
        await runQuery(`
            UPDATE addresses SET is_default = 0 WHERE user_id = ?
        `, [req.session.userId]);
        
        await runQuery(`
            UPDATE addresses SET is_default = 1 WHERE id = ? AND user_id = ?
        `, [addressId, req.session.userId]);
        
        await runQuery('COMMIT');
        
        res.json({ success: true, message: '已设为默认地址' });
    } catch (error) {
        await runQuery('ROLLBACK');
        console.error('Set default address error:', error);
        res.status(500).json({ error: '设置默认地址失败' });
    }
});

app.delete('/api/addresses/:id', isAuthenticated, async (req, res) => {
    const addressId = req.params.id;
    
    try {
        const existingAddress = await getQuery(`
            SELECT * FROM addresses WHERE id = ? AND user_id = ?
        `, [addressId, req.session.userId]);
        
        if (!existingAddress) {
            return res.status(404).json({ error: '地址不存在' });
        }
        
        const result = await runQuery(`
            DELETE FROM addresses WHERE id = ? AND user_id = ?
        `, [addressId, req.session.userId]);
        
        if (result.changes === 0) {
            return res.status(404).json({ error: '地址不存在' });
        }
        
        res.json({ success: true, message: '地址已删除' });
    } catch (error) {
        console.error('Delete address error:', error);
        res.status(500).json({ error: '删除地址失败' });
    }
});

app.get('/api/shipping-fee', async (req, res) => {
    const { province } = req.query;
    
    if (!province) {
        return res.status(400).json({ error: '请提供省份信息' });
    }
    
    try {
        let shippingFee = 5;
        
        if (province === '新疆维吾尔自治区' || province === '新疆' || 
            province === '西藏自治区' || province === '西藏') {
            shippingFee = 10;
        }
        
        res.json({
            success: true,
            shipping_fee: shippingFee,
            province: province
        });
    } catch (error) {
        console.error('Calculate shipping fee error:', error);
        res.status(500).json({ error: '计算运费失败' });
    }
});

app.put('/api/orders/:id/address', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    const { address_id, name, phone, province, city, district, detail_address } = req.body;
    
    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);
        
        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }
        
        if (order.status !== 'paid') {
            return res.status(400).json({ error: '只有待发货状态的订单才能修改地址' });
        }
        
        let newAddress = {
            name: name,
            phone: phone,
            province: province,
            city: city,
            district: district,
            detail_address: detail_address
        };
        
        if (address_id) {
            const selectedAddress = await getQuery(`
                SELECT * FROM addresses WHERE id = ? AND user_id = ?
            `, [address_id, req.session.userId]);
            
            if (selectedAddress) {
                newAddress = {
                    name: selectedAddress.name,
                    phone: selectedAddress.phone,
                    province: selectedAddress.province,
                    city: selectedAddress.city,
                    district: selectedAddress.district,
                    detail_address: selectedAddress.detail_address
                };
                
                await runQuery(`
                    UPDATE addresses SET last_used_at = datetime('now') WHERE id = ?
                `, [address_id]);
            }
        }
        
        if (!newAddress.name || !newAddress.phone || !newAddress.province || 
            !newAddress.city || !newAddress.district || !newAddress.detail_address) {
            return res.status(400).json({ error: '地址信息不完整' });
        }
        
        const oldAddress = {
            name: order.address_name,
            phone: order.address_phone,
            province: order.address_province,
            city: order.address_city,
            district: order.address_district,
            detail_address: order.address_detail
        };
        
        await runQuery('BEGIN TRANSACTION');
        
        if (oldAddress.name || oldAddress.phone) {
            await runQuery(`
                INSERT INTO address_change_records (
                    order_id, user_id,
                    old_name, old_phone, old_province, old_city, old_district, old_detail_address,
                    new_name, new_phone, new_province, new_city, new_district, new_detail_address
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `, [
                orderId, req.session.userId,
                oldAddress.name, oldAddress.phone, oldAddress.province, 
                oldAddress.city, oldAddress.district, oldAddress.detail_address,
                newAddress.name, newAddress.phone, newAddress.province,
                newAddress.city, newAddress.district, newAddress.detail_address
            ]);
        }
        
        await runQuery(`
            UPDATE orders 
            SET address_name = ?, address_phone = ?, address_province = ?, 
                address_city = ?, address_district = ?, address_detail = ?,
                address_updated = 1, updated_at = datetime('now')
            WHERE id = ?
        `, [
            newAddress.name, newAddress.phone, newAddress.province,
            newAddress.city, newAddress.district, newAddress.detail_address,
            orderId
        ]);
        
        const notificationResult = await runQuery(`
            INSERT INTO notifications (shop_id, order_id, type, title, content)
            VALUES (?, ?, 'address_change', '订单地址已修改', ?)
        `, [
            order.shop_id || 0,
            orderId,
            `订单 #${orderId} 的收货地址已修改为：${newAddress.province}${newAddress.city}${newAddress.district}${newAddress.detail_address}，收件人：${newAddress.name}，电话：${newAddress.phone}`
        ]);
        
        await runQuery('COMMIT');
        
        res.json({ 
            success: true, 
            message: '订单地址已更新',
            address: newAddress,
            has_changes: oldAddress.name ? true : false
        });
    } catch (error) {
        await runQuery('ROLLBACK');
        console.error('Update order address error:', error);
        res.status(500).json({ error: '更新订单地址失败' });
    }
});

app.get('/api/orders/:id/address-history', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    
    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);
        
        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }
        
        const history = await allQuery(`
            SELECT * FROM address_change_records 
            WHERE order_id = ? 
            ORDER BY changed_at DESC
        `, [orderId]);
        
        res.json({
            order_id: orderId,
            current_address: {
                name: order.address_name,
                phone: order.address_phone,
                province: order.address_province,
                city: order.address_city,
                district: order.address_district,
                detail: order.address_detail,
                updated: order.address_updated === 1
            },
            change_history: history
        });
    } catch (error) {
        console.error('Get address history error:', error);
        res.status(500).json({ error: '获取地址变更记录失败' });
    }
});

app.get('/api/seller/notifications', isSeller, async (req, res) => {
    const { page = 1, limit = 20, unread_only } = req.query;
    
    try {
        let sql = `
            SELECT n.*, o.id as order_id, o.total_price as order_amount,
                   p.name as product_name, p.image as product_image,
                   u.username as user_name
            FROM notifications n
            JOIN orders o ON n.order_id = o.id
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
            WHERE n.shop_id = ?
        `;
        let params = [req.shopId];
        let countSql = `
            SELECT COUNT(*) as total FROM notifications WHERE shop_id = ?
        `;
        let countParams = [req.shopId];
        
        if (unread_only === 'true') {
            sql += ' AND n.is_read = 0';
            countSql += ' AND is_read = 0';
        }
        
        sql += ' ORDER BY n.created_at DESC';
        
        const countResult = await getQuery(countSql, countParams);
        const total = countResult.total || 0;
        
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const offset = (pageNum - 1) * limitNum;
        
        sql += ' LIMIT ? OFFSET ?';
        params.push(limitNum, offset);
        
        const notifications = await allQuery(sql, params);
        
        res.json({
            notifications,
            total,
            page: pageNum,
            limit: limitNum,
            total_pages: Math.ceil(total / limitNum)
        });
    } catch (error) {
        console.error('Get seller notifications error:', error);
        res.status(500).json({ error: '获取通知列表失败' });
    }
});

app.get('/api/seller/notifications/unread-count', isSeller, async (req, res) => {
    try {
        const result = await getQuery(`
            SELECT COUNT(*) as count FROM notifications WHERE shop_id = ? AND is_read = 0
        `, [req.shopId]);
        
        res.json({
            success: true,
            unread_count: result.count || 0
        });
    } catch (error) {
        console.error('Get unread count error:', error);
        res.status(500).json({ error: '获取未读数量失败' });
    }
});

app.put('/api/seller/notifications/:id/read', isSeller, async (req, res) => {
    const notificationId = req.params.id;
    
    try {
        const notification = await getQuery(`
            SELECT * FROM notifications WHERE id = ? AND shop_id = ?
        `, [notificationId, req.shopId]);
        
        if (!notification) {
            return res.status(404).json({ error: '通知不存在' });
        }
        
        await runQuery(`
            UPDATE notifications SET is_read = 1 WHERE id = ?
        `, [notificationId]);
        
        res.json({ success: true, message: '已标记为已读' });
    } catch (error) {
        console.error('Mark notification read error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.put('/api/seller/notifications/read-all', isSeller, async (req, res) => {
    try {
        await runQuery(`
            UPDATE notifications SET is_read = 1 WHERE shop_id = ? AND is_read = 0
        `, [req.shopId]);
        
        res.json({ success: true, message: '已全部标记为已读' });
    } catch (error) {
        console.error('Mark all read error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.get('/api/region/provinces', async (req, res) => {
    try {
        const provinces = [
            { code: '110000', name: '北京市' },
            { code: '120000', name: '天津市' },
            { code: '130000', name: '河北省' },
            { code: '140000', name: '山西省' },
            { code: '150000', name: '内蒙古自治区' },
            { code: '210000', name: '辽宁省' },
            { code: '220000', name: '吉林省' },
            { code: '230000', name: '黑龙江省' },
            { code: '310000', name: '上海市' },
            { code: '320000', name: '江苏省' },
            { code: '330000', name: '浙江省' },
            { code: '340000', name: '安徽省' },
            { code: '350000', name: '福建省' },
            { code: '360000', name: '江西省' },
            { code: '370000', name: '山东省' },
            { code: '410000', name: '河南省' },
            { code: '420000', name: '湖北省' },
            { code: '430000', name: '湖南省' },
            { code: '440000', name: '广东省' },
            { code: '450000', name: '广西壮族自治区' },
            { code: '460000', name: '海南省' },
            { code: '500000', name: '重庆市' },
            { code: '510000', name: '四川省' },
            { code: '520000', name: '贵州省' },
            { code: '530000', name: '云南省' },
            { code: '540000', name: '西藏自治区' },
            { code: '610000', name: '陕西省' },
            { code: '620000', name: '甘肃省' },
            { code: '630000', name: '青海省' },
            { code: '640000', name: '宁夏回族自治区' },
            { code: '650000', name: '新疆维吾尔自治区' },
            { code: '710000', name: '台湾省' },
            { code: '810000', name: '香港特别行政区' },
            { code: '820000', name: '澳门特别行政区' }
        ];
        
        res.json(provinces);
    } catch (error) {
        console.error('Get provinces error:', error);
        res.status(500).json({ error: '获取省份列表失败' });
    }
});

app.get('/api/region/cities', async (req, res) => {
    const { province } = req.query;
    
    if (!province) {
        return res.status(400).json({ error: '请提供省份' });
    }
    
    try {
        const cityData = {
            '北京市': [{ code: '110100', name: '北京市' }],
            '天津市': [{ code: '120100', name: '天津市' }],
            '上海市': [{ code: '310100', name: '上海市' }],
            '重庆市': [{ code: '500100', name: '重庆市' }],
            '河北省': [
                { code: '130100', name: '石家庄市' }, { code: '130200', name: '唐山市' },
                { code: '130300', name: '秦皇岛市' }, { code: '130400', name: '邯郸市' },
                { code: '130500', name: '邢台市' }, { code: '130600', name: '保定市' },
                { code: '130700', name: '张家口市' }, { code: '130800', name: '承德市' },
                { code: '130900', name: '沧州市' }, { code: '131000', name: '廊坊市' },
                { code: '131100', name: '衡水市' }
            ],
            '山西省': [
                { code: '140100', name: '太原市' }, { code: '140200', name: '大同市' },
                { code: '140300', name: '阳泉市' }, { code: '140400', name: '长治市' },
                { code: '140500', name: '晋城市' }, { code: '140600', name: '朔州市' },
                { code: '140700', name: '晋中市' }, { code: '140800', name: '运城市' },
                { code: '140900', name: '忻州市' }, { code: '141000', name: '临汾市' },
                { code: '141100', name: '吕梁市' }
            ],
            '内蒙古自治区': [
                { code: '150100', name: '呼和浩特市' }, { code: '150200', name: '包头市' },
                { code: '150300', name: '乌海市' }, { code: '150400', name: '赤峰市' },
                { code: '150500', name: '通辽市' }, { code: '150600', name: '鄂尔多斯市' },
                { code: '150700', name: '呼伦贝尔市' }, { code: '150800', name: '巴彦淖尔市' },
                { code: '150900', name: '乌兰察布市' }, { code: '152200', name: '兴安盟' },
                { code: '152500', name: '锡林郭勒盟' }, { code: '152900', name: '阿拉善盟' }
            ],
            '辽宁省': [
                { code: '210100', name: '沈阳市' }, { code: '210200', name: '大连市' },
                { code: '210300', name: '鞍山市' }, { code: '210400', name: '抚顺市' },
                { code: '210500', name: '本溪市' }, { code: '210600', name: '丹东市' },
                { code: '210700', name: '锦州市' }, { code: '210800', name: '营口市' },
                { code: '210900', name: '阜新市' }, { code: '211000', name: '辽阳市' },
                { code: '211100', name: '盘锦市' }, { code: '211200', name: '铁岭市' },
                { code: '211300', name: '朝阳市' }, { code: '211400', name: '葫芦岛市' }
            ],
            '吉林省': [
                { code: '220100', name: '长春市' }, { code: '220200', name: '吉林市' },
                { code: '220300', name: '四平市' }, { code: '220400', name: '辽源市' },
                { code: '220500', name: '通化市' }, { code: '220600', name: '白山市' },
                { code: '220700', name: '松原市' }, { code: '220800', name: '白城市' },
                { code: '222400', name: '延边朝鲜族自治州' }
            ],
            '黑龙江省': [
                { code: '230100', name: '哈尔滨市' }, { code: '230200', name: '齐齐哈尔市' },
                { code: '230300', name: '鸡西市' }, { code: '230400', name: '鹤岗市' },
                { code: '230500', name: '双鸭山市' }, { code: '230600', name: '大庆市' },
                { code: '230700', name: '伊春市' }, { code: '230800', name: '佳木斯市' },
                { code: '230900', name: '七台河市' }, { code: '231000', name: '牡丹江市' },
                { code: '231100', name: '黑河市' }, { code: '231200', name: '绥化市' },
                { code: '232700', name: '大兴安岭地区' }
            ],
            '江苏省': [
                { code: '320100', name: '南京市' }, { code: '320200', name: '无锡市' },
                { code: '320300', name: '徐州市' }, { code: '320400', name: '常州市' },
                { code: '320500', name: '苏州市' }, { code: '320600', name: '南通市' },
                { code: '320700', name: '连云港市' }, { code: '320800', name: '淮安市' },
                { code: '320900', name: '盐城市' }, { code: '321000', name: '扬州市' },
                { code: '321100', name: '镇江市' }, { code: '321200', name: '泰州市' },
                { code: '321300', name: '宿迁市' }
            ],
            '浙江省': [
                { code: '330100', name: '杭州市' }, { code: '330200', name: '宁波市' },
                { code: '330300', name: '温州市' }, { code: '330400', name: '嘉兴市' },
                { code: '330500', name: '湖州市' }, { code: '330600', name: '绍兴市' },
                { code: '330700', name: '金华市' }, { code: '330800', name: '衢州市' },
                { code: '330900', name: '舟山市' }, { code: '331000', name: '台州市' },
                { code: '331100', name: '丽水市' }
            ],
            '安徽省': [
                { code: '340100', name: '合肥市' }, { code: '340200', name: '芜湖市' },
                { code: '340300', name: '蚌埠市' }, { code: '340400', name: '淮南市' },
                { code: '340500', name: '马鞍山市' }, { code: '340600', name: '淮北市' },
                { code: '340700', name: '铜陵市' }, { code: '340800', name: '安庆市' },
                { code: '341000', name: '黄山市' }, { code: '341100', name: '滁州市' },
                { code: '341200', name: '阜阳市' }, { code: '341300', name: '宿州市' },
                { code: '341500', name: '六安市' }, { code: '341600', name: '亳州市' },
                { code: '341700', name: '池州市' }, { code: '341800', name: '宣城市' }
            ],
            '福建省': [
                { code: '350100', name: '福州市' }, { code: '350200', name: '厦门市' },
                { code: '350300', name: '莆田市' }, { code: '350400', name: '三明市' },
                { code: '350500', name: '泉州市' }, { code: '350600', name: '漳州市' },
                { code: '350700', name: '南平市' }, { code: '350800', name: '龙岩市' },
                { code: '350900', name: '宁德市' }
            ],
            '江西省': [
                { code: '360100', name: '南昌市' }, { code: '360200', name: '景德镇市' },
                { code: '360300', name: '萍乡市' }, { code: '360400', name: '九江市' },
                { code: '360500', name: '新余市' }, { code: '360600', name: '鹰潭市' },
                { code: '360700', name: '赣州市' }, { code: '360800', name: '吉安市' },
                { code: '360900', name: '宜春市' }, { code: '361000', name: '抚州市' },
                { code: '361100', name: '上饶市' }
            ],
            '山东省': [
                { code: '370100', name: '济南市' }, { code: '370200', name: '青岛市' },
                { code: '370300', name: '淄博市' }, { code: '370400', name: '枣庄市' },
                { code: '370500', name: '东营市' }, { code: '370600', name: '烟台市' },
                { code: '370700', name: '潍坊市' }, { code: '370800', name: '济宁市' },
                { code: '370900', name: '泰安市' }, { code: '371000', name: '威海市' },
                { code: '371100', name: '日照市' }, { code: '371200', name: '莱芜市' },
                { code: '371300', name: '临沂市' }, { code: '371400', name: '德州市' },
                { code: '371500', name: '聊城市' }, { code: '371600', name: '滨州市' },
                { code: '371700', name: '菏泽市' }
            ],
            '河南省': [
                { code: '410100', name: '郑州市' }, { code: '410200', name: '开封市' },
                { code: '410300', name: '洛阳市' }, { code: '410400', name: '平顶山市' },
                { code: '410500', name: '安阳市' }, { code: '410600', name: '鹤壁市' },
                { code: '410700', name: '新乡市' }, { code: '410800', name: '焦作市' },
                { code: '410900', name: '濮阳市' }, { code: '411000', name: '许昌市' },
                { code: '411100', name: '漯河市' }, { code: '411200', name: '三门峡市' },
                { code: '411300', name: '南阳市' }, { code: '411400', name: '商丘市' },
                { code: '411500', name: '信阳市' }, { code: '411600', name: '周口市' },
                { code: '411700', name: '驻马店市' }, { code: '411800', name: '济源市' }
            ],
            '湖北省': [
                { code: '420100', name: '武汉市' }, { code: '420200', name: '黄石市' },
                { code: '420300', name: '十堰市' }, { code: '420500', name: '宜昌市' },
                { code: '420600', name: '襄阳市' }, { code: '420700', name: '鄂州市' },
                { code: '420800', name: '荆门市' }, { code: '420900', name: '孝感市' },
                { code: '421000', name: '荆州市' }, { code: '421100', name: '黄冈市' },
                { code: '421200', name: '咸宁市' }, { code: '421300', name: '随州市' },
                { code: '422800', name: '恩施土家族苗族自治州' }, { code: '429004', name: '仙桃市' },
                { code: '429005', name: '潜江市' }, { code: '429006', name: '天门市' },
                { code: '429021', name: '神农架林区' }
            ],
            '湖南省': [
                { code: '430100', name: '长沙市' }, { code: '430200', name: '株洲市' },
                { code: '430300', name: '湘潭市' }, { code: '430400', name: '衡阳市' },
                { code: '430500', name: '邵阳市' }, { code: '430600', name: '岳阳市' },
                { code: '430700', name: '常德市' }, { code: '430800', name: '张家界市' },
                { code: '430900', name: '益阳市' }, { code: '431000', name: '郴州市' },
                { code: '431100', name: '永州市' }, { code: '431200', name: '怀化市' },
                { code: '431300', name: '娄底市' }, { code: '433100', name: '湘西土家族苗族自治州' }
            ],
            '广东省': [
                { code: '440100', name: '广州市' }, { code: '440300', name: '深圳市' },
                { code: '440400', name: '珠海市' }, { code: '440500', name: '汕头市' },
                { code: '440600', name: '佛山市' }, { code: '440700', name: '江门市' },
                { code: '440800', name: '湛江市' }, { code: '440900', name: '茂名市' },
                { code: '441200', name: '肇庆市' }, { code: '441300', name: '惠州市' },
                { code: '441400', name: '梅州市' }, { code: '441500', name: '汕尾市' },
                { code: '441600', name: '河源市' }, { code: '441700', name: '阳江市' },
                { code: '441800', name: '清远市' }, { code: '441900', name: '东莞市' },
                { code: '442000', name: '中山市' }, { code: '445100', name: '潮州市' },
                { code: '445200', name: '揭阳市' }, { code: '445300', name: '云浮市' }
            ],
            '广西壮族自治区': [
                { code: '450100', name: '南宁市' }, { code: '450200', name: '柳州市' },
                { code: '450300', name: '桂林市' }, { code: '450400', name: '梧州市' },
                { code: '450500', name: '北海市' }, { code: '450600', name: '防城港市' },
                { code: '450700', name: '钦州市' }, { code: '450800', name: '贵港市' },
                { code: '450900', name: '玉林市' }, { code: '451000', name: '百色市' },
                { code: '451100', name: '贺州市' }, { code: '451200', name: '河池市' },
                { code: '451300', name: '来宾市' }, { code: '451400', name: '崇左市' }
            ],
            '海南省': [
                { code: '460100', name: '海口市' }, { code: '460200', name: '三亚市' },
                { code: '460300', name: '三沙市' }, { code: '460400', name: '儋州市' },
                { code: '469001', name: '五指山市' }, { code: '469002', name: '琼海市' },
                { code: '469005', name: '文昌市' }, { code: '469006', name: '万宁市' },
                { code: '469007', name: '东方市' }, { code: '469021', name: '定安县' },
                { code: '469022', name: '屯昌县' }, { code: '469023', name: '澄迈县' },
                { code: '469024', name: '临高县' }, { code: '469025', name: '白沙黎族自治县' },
                { code: '469026', name: '昌江黎族自治县' }, { code: '469027', name: '乐东黎族自治县' },
                { code: '469028', name: '陵水黎族自治县' }, { code: '469029', name: '保亭黎族苗族自治县' },
                { code: '469030', name: '琼中黎族苗族自治县' }
            ],
            '四川省': [
                { code: '510100', name: '成都市' }, { code: '510300', name: '自贡市' },
                { code: '510400', name: '攀枝花市' }, { code: '510500', name: '泸州市' },
                { code: '510600', name: '德阳市' }, { code: '510700', name: '绵阳市' },
                { code: '510800', name: '广元市' }, { code: '510900', name: '遂宁市' },
                { code: '511000', name: '内江市' }, { code: '511100', name: '乐山市' },
                { code: '511300', name: '南充市' }, { code: '511400', name: '眉山市' },
                { code: '511500', name: '宜宾市' }, { code: '511600', name: '广安市' },
                { code: '511700', name: '达州市' }, { code: '511800', name: '雅安市' },
                { code: '511900', name: '巴中市' }, { code: '512000', name: '资阳市' },
                { code: '513200', name: '阿坝藏族羌族自治州' }, { code: '513300', name: '甘孜藏族自治州' },
                { code: '513400', name: '凉山彝族自治州' }
            ],
            '贵州省': [
                { code: '520100', name: '贵阳市' }, { code: '520200', name: '六盘水市' },
                { code: '520300', name: '遵义市' }, { code: '520400', name: '安顺市' },
                { code: '520500', name: '毕节市' }, { code: '520600', name: '铜仁市' },
                { code: '522300', name: '黔西南布依族苗族自治州' }, { code: '522600', name: '黔东南苗族侗族自治州' },
                { code: '522700', name: '黔南布依族苗族自治州' }
            ],
            '云南省': [
                { code: '530100', name: '昆明市' }, { code: '530300', name: '曲靖市' },
                { code: '530400', name: '玉溪市' }, { code: '530500', name: '保山市' },
                { code: '530600', name: '昭通市' }, { code: '530700', name: '丽江市' },
                { code: '530800', name: '普洱市' }, { code: '530900', name: '临沧市' },
                { code: '532300', name: '楚雄彝族自治州' }, { code: '532500', name: '红河哈尼族彝族自治州' },
                { code: '532600', name: '文山壮族苗族自治州' }, { code: '532800', name: '西双版纳傣族自治州' },
                { code: '532900', name: '大理白族自治州' }, { code: '533100', name: '德宏傣族景颇族自治州' },
                { code: '533300', name: '怒江傈僳族自治州' }, { code: '533400', name: '迪庆藏族自治州' }
            ],
            '西藏自治区': [
                { code: '540100', name: '拉萨市' }, { code: '540200', name: '日喀则市' },
                { code: '540300', name: '昌都市' }, { code: '540400', name: '林芝市' },
                { code: '540500', name: '山南市' }, { code: '540600', name: '那曲市' },
                { code: '542500', name: '阿里地区' }
            ],
            '陕西省': [
                { code: '610100', name: '西安市' }, { code: '610200', name: '铜川市' },
                { code: '610300', name: '宝鸡市' }, { code: '610400', name: '咸阳市' },
                { code: '610500', name: '渭南市' }, { code: '610600', name: '延安市' },
                { code: '610700', name: '汉中市' }, { code: '610800', name: '榆林市' },
                { code: '610900', name: '安康市' }, { code: '611000', name: '商洛市' }
            ],
            '甘肃省': [
                { code: '620100', name: '兰州市' }, { code: '620200', name: '嘉峪关市' },
                { code: '620300', name: '金昌市' }, { code: '620400', name: '白银市' },
                { code: '620500', name: '天水市' }, { code: '620600', name: '武威市' },
                { code: '620700', name: '张掖市' }, { code: '620800', name: '平凉市' },
                { code: '620900', name: '酒泉市' }, { code: '621000', name: '庆阳市' },
                { code: '621100', name: '定西市' }, { code: '621200', name: '陇南市' },
                { code: '622900', name: '临夏回族自治州' }, { code: '623000', name: '甘南藏族自治州' }
            ],
            '青海省': [
                { code: '630100', name: '西宁市' }, { code: '630200', name: '海东市' },
                { code: '632200', name: '海北藏族自治州' }, { code: '632300', name: '黄南藏族自治州' },
                { code: '632500', name: '海南藏族自治州' }, { code: '632600', name: '果洛藏族自治州' },
                { code: '632700', name: '玉树藏族自治州' }, { code: '632800', name: '海西蒙古族藏族自治州' }
            ],
            '宁夏回族自治区': [
                { code: '640100', name: '银川市' }, { code: '640200', name: '石嘴山市' },
                { code: '640300', name: '吴忠市' }, { code: '640400', name: '固原市' },
                { code: '640500', name: '中卫市' }
            ],
            '新疆维吾尔自治区': [
                { code: '650100', name: '乌鲁木齐市' }, { code: '650200', name: '克拉玛依市' },
                { code: '650400', name: '吐鲁番市' }, { code: '650500', name: '哈密市' },
                { code: '652300', name: '昌吉回族自治州' }, { code: '652700', name: '博尔塔拉蒙古自治州' },
                { code: '652800', name: '巴音郭楞蒙古自治州' }, { code: '652900', name: '阿克苏地区' },
                { code: '653000', name: '克孜勒苏柯尔克孜自治州' }, { code: '653100', name: '喀什地区' },
                { code: '653200', name: '和田地区' }, { code: '654000', name: '伊犁哈萨克自治州' },
                { code: '654200', name: '塔城地区' }, { code: '654300', name: '阿勒泰地区' },
                { code: '659001', name: '石河子市' }, { code: '659002', name: '阿拉尔市' },
                { code: '659003', name: '图木舒克市' }, { code: '659004', name: '五家渠市' },
                { code: '659005', name: '北屯市' }, { code: '659006', name: '铁门关市' },
                { code: '659007', name: '双河市' }, { code: '659008', name: '可克达拉市' },
                { code: '659009', name: '昆玉市' }, { code: '659010', name: '胡杨河市' }
            ],
            '台湾省': [
                { code: '710100', name: '台北市' }, { code: '710200', name: '高雄市' },
                { code: '710300', name: '新北市' }, { code: '710400', name: '台中市' },
                { code: '710500', name: '台南市' }, { code: '710600', name: '桃园市' },
                { code: '712100', name: '新竹县' }, { code: '712200', name: '苗栗县' },
                { code: '712300', name: '彰化县' }, { code: '712400', name: '南投县' },
                { code: '712500', name: '云林县' }, { code: '712600', name: '嘉义县' },
                { code: '712700', name: '屏东县' }, { code: '712800', name: '宜兰县' },
                { code: '712900', name: '花莲县' }, { code: '713000', name: '台东县' },
                { code: '713100', name: '澎湖县' }, { code: '713200', name: '金门县' },
                { code: '713300', name: '连江县' }
            ],
            '香港特别行政区': [
                { code: '810100', name: '香港岛' }, { code: '810200', name: '九龙' },
                { code: '810300', name: '新界' }
            ],
            '澳门特别行政区': [
                { code: '820100', name: '澳门半岛' }, { code: '820200', name: '离岛' }
            ]
        };
        
        const cities = cityData[province] || [];
        res.json(cities);
    } catch (error) {
        console.error('Get cities error:', error);
        res.status(500).json({ error: '获取城市列表失败' });
    }
});

app.get('/api/region/districts', async (req, res) => {
    const { province, city } = req.query;
    
    if (!province || !city) {
        return res.status(400).json({ error: '请提供省份和城市' });
    }
    
    try {
        const districtData = {
            '北京市': {
                '北京市': [
                    { code: '110101', name: '东城区' }, { code: '110102', name: '西城区' },
                    { code: '110105', name: '朝阳区' }, { code: '110106', name: '丰台区' },
                    { code: '110107', name: '石景山区' }, { code: '110108', name: '海淀区' },
                    { code: '110109', name: '门头沟区' }, { code: '110111', name: '房山区' },
                    { code: '110112', name: '通州区' }, { code: '110113', name: '顺义区' },
                    { code: '110114', name: '昌平区' }, { code: '110115', name: '大兴区' },
                    { code: '110116', name: '怀柔区' }, { code: '110117', name: '平谷区' },
                    { code: '110118', name: '密云区' }, { code: '110119', name: '延庆区' }
                ]
            },
            '上海市': {
                '上海市': [
                    { code: '310101', name: '黄浦区' }, { code: '310104', name: '徐汇区' },
                    { code: '310105', name: '长宁区' }, { code: '310106', name: '静安区' },
                    { code: '310107', name: '普陀区' }, { code: '310109', name: '虹口区' },
                    { code: '310110', name: '杨浦区' }, { code: '310112', name: '闵行区' },
                    { code: '310113', name: '宝山区' }, { code: '310114', name: '嘉定区' },
                    { code: '310115', name: '浦东新区' }, { code: '310116', name: '金山区' },
                    { code: '310117', name: '松江区' }, { code: '310118', name: '青浦区' },
                    { code: '310120', name: '奉贤区' }, { code: '310151', name: '崇明区' }
                ]
            },
            '广东省': {
                '广州市': [
                    { code: '440103', name: '荔湾区' }, { code: '440104', name: '越秀区' },
                    { code: '440105', name: '海珠区' }, { code: '440106', name: '天河区' },
                    { code: '440111', name: '白云区' }, { code: '440112', name: '黄埔区' },
                    { code: '440113', name: '番禺区' }, { code: '440114', name: '花都区' },
                    { code: '440115', name: '南沙区' }, { code: '440117', name: '从化区' },
                    { code: '440118', name: '增城区' }
                ],
                '深圳市': [
                    { code: '440303', name: '罗湖区' }, { code: '440304', name: '福田区' },
                    { code: '440305', name: '南山区' }, { code: '440306', name: '宝安区' },
                    { code: '440307', name: '龙岗区' }, { code: '440308', name: '盐田区' },
                    { code: '440309', name: '龙华区' }, { code: '440310', name: '坪山区' },
                    { code: '440311', name: '光明区' }
                ]
            },
            '浙江省': {
                '杭州市': [
                    { code: '330102', name: '上城区' }, { code: '330105', name: '拱墅区' },
                    { code: '330106', name: '西湖区' }, { code: '330108', name: '滨江区' },
                    { code: '330109', name: '萧山区' }, { code: '330110', name: '余杭区' },
                    { code: '330111', name: '富阳区' }, { code: '330112', name: '临安区' },
                    { code: '330122', name: '桐庐县' }, { code: '330127', name: '淳安县' },
                    { code: '330182', name: '建德市' }
                ],
                '宁波市': [
                    { code: '330203', name: '海曙区' }, { code: '330205', name: '江北区' },
                    { code: '330206', name: '北仑区' }, { code: '330211', name: '镇海区' },
                    { code: '330212', name: '鄞州区' }, { code: '330213', name: '奉化区' },
                    { code: '330225', name: '象山县' }, { code: '330226', name: '宁海县' },
                    { code: '330281', name: '余姚市' }, { code: '330282', name: '慈溪市' }
                ]
            },
            '江苏省': {
                '南京市': [
                    { code: '320102', name: '玄武区' }, { code: '320104', name: '秦淮区' },
                    { code: '320105', name: '建邺区' }, { code: '320106', name: '鼓楼区' },
                    { code: '320111', name: '浦口区' }, { code: '320113', name: '栖霞区' },
                    { code: '320114', name: '雨花台区' }, { code: '320115', name: '江宁区' },
                    { code: '320116', name: '六合区' }, { code: '320117', name: '溧水区' },
                    { code: '320118', name: '高淳区' }
                ],
                '苏州市': [
                    { code: '320505', name: '虎丘区' }, { code: '320506', name: '吴中区' },
                    { code: '320507', name: '相城区' }, { code: '320508', name: '姑苏区' },
                    { code: '320509', name: '吴江区' }, { code: '320581', name: '常熟市' },
                    { code: '320582', name: '张家港市' }, { code: '320583', name: '昆山市' },
                    { code: '320585', name: '太仓市' }
                ]
            }
        };
        
        const districts = (districtData[province] && districtData[province][city]) || [
            { code: '001', name: '区县1' },
            { code: '002', name: '区县2' },
            { code: '003', name: '区县3' }
        ];
        
        res.json(districts);
    } catch (error) {
        console.error('Get districts error:', error);
        res.status(500).json({ error: '获取区县列表失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
