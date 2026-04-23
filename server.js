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
                is_admin: user.is_admin === 1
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
        const user = await getQuery('SELECT id, username, balance, is_admin FROM users WHERE id = ?', [req.session.userId]);
        if (user) {
            res.json({
                ...user,
                is_admin: user.is_admin === 1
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
        const products = await allQuery('SELECT * FROM products ORDER BY created_at DESC');
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.get('/api/products/:id', async (req, res) => {
    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [req.params.id]);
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
        let imagePath = image_url || '';
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        const result = await runQuery(`
            INSERT INTO products (name, image, stock, price, description)
            VALUES (?, ?, ?, ?, ?)
        `, [name, imagePath, parseInt(stock) || 0, parseFloat(price), description || '']);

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
                   u.username as user_name
            FROM orders o
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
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

app.post('/api/orders/:id/ship', isAdmin, async (req, res) => {
    const orderId = req.params.id;
    const { shipping_company, tracking_number } = req.body;

    if (!shipping_company || !tracking_number) {
        return res.status(400).json({ error: '物流公司和物流单号是必填项' });
    }

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ?
        `, [orderId]);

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
            WHERE id = ?
        `, [shipping_company, tracking_number, orderId]);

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

app.post('/api/orders/:id/approve-refund', isAdmin, async (req, res) => {
    const orderId = req.params.id;

    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ?
        `, [orderId]);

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
                WHERE id = ?
            `, [orderId]);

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

app.post('/api/orders/:id/reject-refund', isAdmin, async (req, res) => {
    const orderId = req.params.id;
    const { reject_reason } = req.body;

    try {
        const order = await getQuery(`
            SELECT o.* FROM orders o WHERE o.id = ?
        `, [orderId]);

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
            WHERE id = ?
        `, [previousStatus, reject_reason || '退款申请被拒绝', orderId]);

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

async function getActivePromotions() {
    const now = new Date().toISOString();
    return await allQuery(`
        SELECT * FROM promotions 
        WHERE status = 1 
        AND start_time <= datetime('now') 
        AND end_time >= datetime('now')
        ORDER BY min_amount ASC
    `);
}

function calculatePromotionDiscount(totalAmount, promotions, selectedPromotionId = null) {
    if (!promotions || promotions.length === 0) {
        return { 
            discount: 0, 
            appliedPromotions: [],
            originalTotal: totalAmount,
            finalTotal: totalAmount
        };
    }

    if (selectedPromotionId) {
        const selectedPromo = promotions.find(p => p.id === selectedPromotionId);
        if (!selectedPromo || totalAmount < selectedPromo.min_amount) {
            return { 
                discount: 0, 
                appliedPromotions: [],
                originalTotal: totalAmount,
                finalTotal: totalAmount
            };
        }

        let discount = 0;
        let appliedPromotions = [];

        if (selectedPromo.is_stackable === 1) {
            const times = Math.floor(totalAmount / selectedPromo.min_amount);
            discount = times * selectedPromo.discount_amount;
            
            if (selectedPromo.max_discount > 0 && discount > selectedPromo.max_discount) {
                discount = selectedPromo.max_discount;
            }

            appliedPromotions.push({
                id: selectedPromo.id,
                name: selectedPromo.name,
                min_amount: selectedPromo.min_amount,
                discount_amount: discount,
                times_applied: times
            });
        } else {
            discount = selectedPromo.discount_amount;
            if (selectedPromo.max_discount > 0 && discount > selectedPromo.max_discount) {
                discount = selectedPromo.max_discount;
            }

            appliedPromotions.push({
                id: selectedPromo.id,
                name: selectedPromo.name,
                min_amount: selectedPromo.min_amount,
                discount_amount: discount,
                times_applied: 1
            });
        }

        if (discount > totalAmount) {
            discount = totalAmount;
        }

        return {
            discount: discount,
            appliedPromotions: appliedPromotions,
            originalTotal: totalAmount,
            finalTotal: totalAmount - discount
        };
    }

    let remainingAmount = totalAmount;
    let totalDiscount = 0;
    let appliedPromotions = [];

    const stackablePromotions = promotions.filter(p => p.is_stackable === 1);
    const nonStackablePromotions = promotions.filter(p => p.is_stackable === 0);

    for (const promo of stackablePromotions) {
        if (remainingAmount >= promo.min_amount) {
            const times = Math.floor(remainingAmount / promo.min_amount);
            let discount = times * promo.discount_amount;
            
            if (promo.max_discount > 0 && discount > promo.max_discount) {
                discount = promo.max_discount;
            }

            totalDiscount += discount;
            remainingAmount -= discount;

            appliedPromotions.push({
                id: promo.id,
                name: promo.name,
                min_amount: promo.min_amount,
                discount_amount: discount,
                times_applied: times
            });
        }
    }

    let maxNonStackableDiscount = 0;
    let bestNonStackablePromo = null;

    for (const promo of nonStackablePromotions) {
        if (remainingAmount >= promo.min_amount) {
            let discount = promo.discount_amount;
            if (promo.max_discount > 0 && discount > promo.max_discount) {
                discount = promo.max_discount;
            }

            if (discount > maxNonStackableDiscount) {
                maxNonStackableDiscount = discount;
                bestNonStackablePromo = promo;
            }
        }
    }

    if (bestNonStackablePromo && maxNonStackableDiscount > 0) {
        totalDiscount += maxNonStackableDiscount;
        appliedPromotions.push({
            id: bestNonStackablePromo.id,
            name: bestNonStackablePromo.name,
            min_amount: bestNonStackablePromo.min_amount,
            discount_amount: maxNonStackableDiscount,
            times_applied: 1
        });
    }

    if (totalDiscount > totalAmount) {
        totalDiscount = totalAmount;
    }

    return {
        discount: totalDiscount,
        appliedPromotions: appliedPromotions,
        originalTotal: totalAmount,
        finalTotal: totalAmount - totalDiscount
    };
}

app.get('/api/promotions', isAdmin, async (req, res) => {
    try {
        const { status, time_filter } = req.query;
        let sql = 'SELECT * FROM promotions WHERE 1=1';
        let params = [];

        if (status !== undefined) {
            sql += ' AND status = ?';
            params.push(parseInt(status));
        }

        if (time_filter === 'not_started') {
            sql += ' AND start_time > ?';
            params.push(new Date().toISOString());
        } else if (time_filter === 'active') {
            sql += ' AND start_time <= ? AND end_time >= ? AND status = 1';
            const now = new Date().toISOString();
            params.push(now);
            params.push(now);
        } else if (time_filter === 'expired') {
            sql += ' AND end_time < ?';
            params.push(new Date().toISOString());
        }

        sql += ' ORDER BY created_at DESC';

        const promotions = await allQuery(sql, params);
        res.json(promotions);
    } catch (error) {
        console.error('Get promotions error:', error);
        res.status(500).json({ error: '获取活动列表失败' });
    }
});

app.get('/api/promotions/active', async (req, res) => {
    try {
        const promotions = await getActivePromotions();
        res.json(promotions);
    } catch (error) {
        console.error('Get active promotions error:', error);
        res.status(500).json({ error: '获取活动列表失败' });
    }
});

app.get('/api/promotions/:id', isAdmin, async (req, res) => {
    try {
        const promotion = await getQuery('SELECT * FROM promotions WHERE id = ?', [req.params.id]);
        if (promotion) {
            res.json(promotion);
        } else {
            res.status(404).json({ error: '活动不存在' });
        }
    } catch (error) {
        console.error('Get promotion error:', error);
        res.status(500).json({ error: '获取活动详情失败' });
    }
});

app.post('/api/promotions', isAdmin, async (req, res) => {
    const { name, description, min_amount, discount_amount, max_discount, start_time, end_time, is_stackable } = req.body;

    if (!name || !min_amount || min_amount <= 0 || !discount_amount || discount_amount <= 0 || !start_time || !end_time) {
        return res.status(400).json({ error: '活动名称、满减门槛、减免金额、开始时间和结束时间是必填项' });
    }

    if (discount_amount >= min_amount) {
        return res.status(400).json({ error: '减免金额必须小于满减门槛' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO promotions (name, description, min_amount, discount_amount, max_discount, start_time, end_time, is_stackable, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
        `, [
            name,
            description || '',
            parseFloat(min_amount),
            parseFloat(discount_amount),
            parseFloat(max_discount) || 0,
            start_time,
            end_time,
            is_stackable !== undefined ? parseInt(is_stackable) : 1
        ]);

        res.json({ success: true, promotion_id: result.lastID });
    } catch (error) {
        console.error('Create promotion error:', error);
        res.status(500).json({ error: '创建活动失败' });
    }
});

app.put('/api/promotions/:id', isAdmin, async (req, res) => {
    const promotionId = req.params.id;
    const { name, description, min_amount, discount_amount, max_discount, start_time, end_time, is_stackable, status } = req.body;

    try {
        const existingPromo = await getQuery('SELECT * FROM promotions WHERE id = ?', [promotionId]);
        if (!existingPromo) {
            return res.status(404).json({ error: '活动不存在' });
        }

        const newMinAmount = min_amount !== undefined ? parseFloat(min_amount) : existingPromo.min_amount;
        const newDiscountAmount = discount_amount !== undefined ? parseFloat(discount_amount) : existingPromo.discount_amount;

        if (newDiscountAmount >= newMinAmount) {
            return res.status(400).json({ error: '减免金额必须小于满减门槛' });
        }

        await runQuery(`
            UPDATE promotions 
            SET name = ?, 
                description = ?, 
                min_amount = ?, 
                discount_amount = ?, 
                max_discount = ?, 
                start_time = ?, 
                end_time = ?, 
                is_stackable = ?, 
                status = ?,
                updated_at = datetime('now')
            WHERE id = ?
        `, [
            name || existingPromo.name,
            description !== undefined ? description : existingPromo.description,
            newMinAmount,
            newDiscountAmount,
            max_discount !== undefined ? parseFloat(max_discount) : existingPromo.max_discount,
            start_time || existingPromo.start_time,
            end_time || existingPromo.end_time,
            is_stackable !== undefined ? parseInt(is_stackable) : existingPromo.is_stackable,
            status !== undefined ? parseInt(status) : existingPromo.status,
            promotionId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update promotion error:', error);
        res.status(500).json({ error: '更新活动失败' });
    }
});

app.delete('/api/promotions/:id', isAdmin, async (req, res) => {
    const promotionId = req.params.id;

    try {
        const result = await runQuery('DELETE FROM promotions WHERE id = ?', [promotionId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '活动不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Delete promotion error:', error);
        res.status(500).json({ error: '删除活动失败' });
    }
});

app.post('/api/promotions/calculate', async (req, res) => {
    try {
        const { total_amount, promotion_id } = req.body;
        
        if (!total_amount || total_amount <= 0) {
            return res.status(400).json({ error: '请提供有效的订单金额' });
        }

        const activePromotions = await getActivePromotions();
        
        let result;
        if (promotion_id) {
            result = calculatePromotionDiscount(total_amount, activePromotions, promotion_id);
        } else {
            result = calculatePromotionDiscount(total_amount, activePromotions);
        }

        res.json({
            success: true,
            ...result,
            available_promotions: activePromotions,
            selected_promotion_id: promotion_id
        });
    } catch (error) {
        console.error('Calculate promotion error:', error);
        res.status(500).json({ error: '计算优惠失败' });
    }
});

app.post('/api/orders/create-with-promotion', isAuthenticated, async (req, res) => {
    const { product_id, quantity, promotion_id } = req.body;
    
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

        const originalTotal = product.price * quantity;
        
        const activePromotions = await getActivePromotions();
        const promoResult = calculatePromotionDiscount(originalTotal, activePromotions, promotion_id);
        
        const finalTotal = promoResult.finalTotal;

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, quantity, original_total, total_price, discount_amount, promotion_applied, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'unpaid')
        `, [
            req.session.userId, 
            product_id, 
            quantity, 
            originalTotal, 
            finalTotal, 
            promoResult.discount,
            promoResult.appliedPromotions.length > 0 ? 1 : 0
        ]);

        const orderId = result.lastID;

        for (const promo of promoResult.appliedPromotions) {
            await runQuery(`
                INSERT INTO order_promotions (order_id, promotion_id, promotion_name, min_amount, discount_amount)
                VALUES (?, ?, ?, ?, ?)
            `, [orderId, promo.id, promo.name, promo.min_amount, promo.discount_amount]);
        }

        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [orderId]);
        const appliedPromos = await allQuery('SELECT * FROM order_promotions WHERE order_id = ?', [orderId]);

        res.json({ 
            success: true, 
            order: order,
            applied_promotions: appliedPromos,
            original_total: originalTotal,
            discount_amount: promoResult.discount,
            final_total: finalTotal
        });
    } catch (error) {
        console.error('Create order with promotion error:', error);
        res.status(500).json({ error: '创建订单失败' });
    }
});

app.post('/api/cart/checkout-with-promotion', isAuthenticated, async (req, res) => {
    const { item_ids, promotion_id } = req.body;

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

        let originalTotal = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemTotal = item.price * item.quantity;
            originalTotal += itemTotal;
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                quantity: item.quantity,
                total_price: itemTotal
            });
        }

        const activePromotions = await getActivePromotions();
        const promoResult = calculatePromotionDiscount(originalTotal, activePromotions, promotion_id);
        
        const finalTotal = promoResult.finalTotal;

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < finalTotal) {
            return res.status(400).json({ 
                error: '余额不足',
                required: finalTotal,
                current: user.balance,
                original_total: originalTotal,
                discount_amount: promoResult.discount
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const orderIds = [];
            const totalOrderCount = cartItems.length;
            
            for (const item of cartItems) {
                const itemOriginalTotal = item.price * item.quantity;
                const itemDiscountRatio = itemOriginalTotal / originalTotal;
                const itemDiscount = promoResult.discount * itemDiscountRatio;
                const itemFinalTotal = itemOriginalTotal - itemDiscount;

                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, original_total, total_price, discount_amount, promotion_applied, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'paid')
                `, [
                    req.session.userId, 
                    item.product_id, 
                    item.quantity, 
                    itemOriginalTotal, 
                    itemFinalTotal, 
                    itemDiscount,
                    promoResult.appliedPromotions.length > 0 ? 1 : 0
                ]);

                const orderId = result.lastID;
                orderIds.push(orderId);

                for (const promo of promoResult.appliedPromotions) {
                    const promoDiscountRatio = promo.discount_amount / promoResult.discount;
                    const promoItemDiscount = itemDiscount * promoDiscountRatio;
                    
                    await runQuery(`
                        INSERT INTO order_promotions (order_id, promotion_id, promotion_name, min_amount, discount_amount)
                        VALUES (?, ?, ?, ?, ?)
                    `, [orderId, promo.id, promo.name, promo.min_amount, promoItemDiscount]);
                }

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
            }

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [finalTotal, req.session.userId]);

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, req.session.userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                original_total: originalTotal,
                discount_amount: promoResult.discount,
                total_price: finalTotal,
                new_balance: updatedUser.balance,
                applied_promotions: promoResult.appliedPromotions,
                details: orderDetails
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Cart checkout with promotion error:', error);
        res.status(500).json({ error: error.message || '结算失败' });
    }
});

app.get('/api/orders/:id/promotions', isAuthenticated, async (req, res) => {
    try {
        const orderId = req.params.id;
        
        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [orderId]);
        
        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (!req.session.isAdmin && order.user_id !== req.session.userId) {
            return res.status(403).json({ error: '无权查看此订单' });
        }

        const promotions = await allQuery('SELECT * FROM order_promotions WHERE order_id = ?', [orderId]);

        res.json({
            order_id: orderId,
            original_total: order.original_total,
            discount_amount: order.discount_amount,
            final_total: order.total_price,
            promotion_applied: order.promotion_applied,
            promotions: promotions
        });
    } catch (error) {
        console.error('Get order promotions error:', error);
        res.status(500).json({ error: '获取订单优惠信息失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
