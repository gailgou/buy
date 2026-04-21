const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const { runQuery, getQuery, allQuery } = require('./database');

const app = express();
const PORT = 3000;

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
        if (user && user.is_seller === 1 && user.shop_id !== null) {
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
        const user = await getQuery('SELECT shop_id, is_seller FROM users WHERE id = ?', [req.session.userId]);
        const isSeller = user && user.is_seller === 1 && user.shop_id !== null;
        
        let sql = `
            SELECT o.*, p.name as product_name, p.image as product_image, p.price as product_price,
                   u.username as user_name, s.name as shop_name
            FROM orders o
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
            LEFT JOIN shops s ON o.shop_id = s.id
        `;
        let params = [];

        if (isSeller) {
            sql += ' WHERE o.shop_id = ?';
            params = [user.shop_id];
            if (status) {
                sql += ' AND o.status = ?';
                params.push(status);
            }
        } else {
            if (status) {
                sql += ' WHERE o.user_id = ? AND o.status = ?';
                params = [req.session.userId, status];
            } else {
                sql += ' WHERE o.user_id = ?';
                params = [req.session.userId];
            }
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

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, quantity, total_price, status)
            VALUES (?, ?, ?, ?, 'unpaid')
        `, [req.session.userId, product_id, quantity, totalPrice]);

        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [result.lastID]);

        res.json({ 
            success: true, 
            order: order
        });
    } catch (error) {
        res.status(500).json({ error: '创建订单失败' });
    }
});

app.post('/api/orders/:id/pay', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    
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
            await runQuery('UPDATE orders SET status = ? WHERE id = ?', ['paid', orderId]);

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
    const { item_ids } = req.body;

    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0) {
        return res.status(400).json({ error: '请选择要结算的商品' });
    }

    try {
        const cartItems = await allQuery(`
            SELECT c.*, p.name, p.image, p.price, p.stock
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
                total_price: itemTotal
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
                    INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                    VALUES (?, ?, ?, ?, 'paid')
                `, [req.session.userId, item.product_id, item.quantity, itemTotal]);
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

app.post('/api/admin/coupons/issue', isAdmin, async (req, res) => {
    const { username, coupon_id } = req.body;

    if (!username || !coupon_id) {
        return res.status(400).json({ error: '用户名和优惠券ID是必填项' });
    }

    try {
        const user = await getQuery('SELECT * FROM users WHERE username = ?', [username]);
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        const coupon = await getQuery('SELECT * FROM coupons WHERE id = ?', [coupon_id]);
        if (!coupon) {
            return res.status(404).json({ error: '优惠券不存在' });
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

app.get('/api/products', async (req, res) => {
    try {
        const products = await allQuery(`
            SELECT p.*, s.name as shop_name, s.id as shop_id
            FROM products p
            LEFT JOIN shops s ON p.shop_id = s.id
            ORDER BY p.created_at DESC
        `);
        res.json(products);
    } catch (error) {
        console.error('Get products error:', error);
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.get('/api/products/:id', async (req, res) => {
    try {
        const product = await getQuery(`
            SELECT p.*, s.name as shop_name, s.id as shop_id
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
        console.error('Get product error:', error);
        res.status(500).json({ error: '获取商品详情失败' });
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
        `;
        let params = [];

        if (req.session.isAdmin) {
            if (status) {
                sql += ' WHERE o.status = ?';
                params = [status];
            }
        } else {
            if (status) {
                sql += ' WHERE o.user_id = ? AND o.status = ?';
                params = [req.session.userId, status];
            } else {
                sql += ' WHERE o.user_id = ?';
                params = [req.session.userId];
            }
        }
        
        sql += ' ORDER BY o.created_at DESC';

        const orders = await allQuery(sql, params);
        res.json(orders);
    } catch (error) {
        console.error('Get orders error:', error);
        res.status(500).json({ error: '获取订单列表失败' });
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

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
