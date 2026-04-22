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

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < order.total_price) {
            return res.status(400).json({ 
                error: '余额不足',
                required: order.total_price,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [order.total_price, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            await runQuery(`UPDATE orders SET status = ?, paid_at = datetime('now') WHERE id = ?`, ['paid', orderId]);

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
                new_balance: updatedUser.balance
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
    const { item_ids, coupon_id } = req.body;

    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0) {
        return res.status(400).json({ error: '请选择要结算的商品' });
    }

    try {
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

        let totalPrice = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemTotal = item.price * item.quantity;
            totalPrice += itemTotal;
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
            const orderIds = [];
            for (const item of cartItems) {
                const itemTotal = item.price * item.quantity;
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, status, shop_id)
                    VALUES (?, ?, ?, ?, 'paid', ?)
                `, [req.session.userId, item.product_id, item.quantity, itemTotal, item.shop_id || 0]);
                orderIds.push(result.lastID);

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
            }

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalPrice, req.session.userId]);

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, req.session.userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                total_price: totalPrice,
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

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
