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

async function ensurePointAccount(userId) {
    const account = await getQuery('SELECT * FROM point_accounts WHERE user_id = ?', [userId]);
    if (!account) {
        await runQuery(`
            INSERT INTO point_accounts (user_id, total_points, used_points, expired_points)
            VALUES (?, 0, 0, 0)
        `, [userId]);
        return await getQuery('SELECT * FROM point_accounts WHERE user_id = ?', [userId]);
    }
    return account;
}

async function getAvailablePoints(userId) {
    const account = await ensurePointAccount(userId);
    return account.total_points - account.used_points - account.expired_points;
}

async function addPoints(userId, points, description, referenceType = null, referenceId = null) {
    if (points <= 0) return;
    
    await ensurePointAccount(userId);
    
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    
    await runQuery(`
        INSERT INTO point_transactions (user_id, points, type, description, reference_type, reference_id, expires_at)
        VALUES (?, ?, 'earn', ?, ?, ?, ?)
    `, [userId, points, description, referenceType, referenceId, expiresAt.toISOString()]);
    
    await runQuery(`
        UPDATE point_accounts 
        SET total_points = total_points + ?, updated_at = CURRENT_TIMESTAMP 
        WHERE user_id = ?
    `, [points, userId]);
}

async function usePoints(userId, points, description, referenceType = null, referenceId = null) {
    if (points <= 0) return false;
    
    const available = await getAvailablePoints(userId);
    if (available < points) return false;
    
    await runQuery(`
        INSERT INTO point_transactions (user_id, points, type, description, reference_type, reference_id)
        VALUES (?, ?, 'spend', ?, ?, ?)
    `, [userId, points, description, referenceType, referenceId]);
    
    await runQuery(`
        UPDATE point_accounts 
        SET used_points = used_points + ?, updated_at = CURRENT_TIMESTAMP 
        WHERE user_id = ?
    `, [points, userId]);
    
    return true;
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
        const orders = await allQuery(`
            SELECT o.*, p.name as product_name, p.image as product_image, p.price as product_price
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.user_id = ?
            ORDER BY o.created_at DESC
        `, [req.session.userId]);

        res.json(orders);
    } catch (error) {
        res.status(500).json({ error: '获取订单列表失败' });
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

            const pointsEarned = Math.floor(order.total_price);
            if (pointsEarned > 0) {
                await addPoints(
                    req.session.userId, 
                    pointsEarned, 
                    `订单支付获得积分（订单#${orderId}）`, 
                    'order', 
                    orderId
                );
            }

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            const availablePoints = await getAvailablePoints(req.session.userId);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                points_earned: pointsEarned,
                available_points: availablePoints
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

            const orderId = result.lastID;
            const pointsEarned = Math.floor(totalPrice);
            if (pointsEarned > 0) {
                await addPoints(
                    req.session.userId, 
                    pointsEarned, 
                    `直接购买获得积分（订单#${orderId}）`, 
                    'order', 
                    orderId
                );
            }

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            const availablePoints = await getAvailablePoints(req.session.userId);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                points_earned: pointsEarned,
                available_points: availablePoints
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

            const pointsEarned = Math.floor(totalPrice);
            if (pointsEarned > 0) {
                await addPoints(
                    req.session.userId, 
                    pointsEarned, 
                    `购物车结算获得积分（订单#${orderIds.join(',')}）`, 
                    'order', 
                    orderIds[0]
                );
            }

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            const availablePoints = await getAvailablePoints(req.session.userId);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                total_price: totalPrice,
                new_balance: updatedUser.balance,
                points_earned: pointsEarned,
                available_points: availablePoints,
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

app.get('/api/points/account', isAuthenticated, async (req, res) => {
    try {
        const account = await ensurePointAccount(req.session.userId);
        const availablePoints = await getAvailablePoints(req.session.userId);
        
        res.json({
            ...account,
            available_points: availablePoints,
            is_admin: req.session.isAdmin
        });
    } catch (error) {
        res.status(500).json({ error: '获取积分账户失败' });
    }
});

app.get('/api/points/transactions', isAuthenticated, async (req, res) => {
    try {
        const transactions = await allQuery(`
            SELECT * FROM point_transactions 
            WHERE user_id = ? 
            ORDER BY created_at DESC
        `, [req.session.userId]);
        
        res.json(transactions);
    } catch (error) {
        res.status(500).json({ error: '获取积分明细失败' });
    }
});

app.get('/api/point-products', async (req, res) => {
    try {
        const products = await allQuery(`
            SELECT pp.*, p.name, p.image, p.stock, p.price as original_price, p.description
            FROM point_products pp
            JOIN products p ON pp.product_id = p.id
            WHERE pp.is_active = 1
            ORDER BY pp.created_at DESC
        `);
        
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取积分商品失败' });
    }
});

app.get('/api/point-products/all', isAdmin, async (req, res) => {
    try {
        const products = await allQuery(`
            SELECT pp.*, p.name, p.image, p.stock, p.price as original_price, p.description
            FROM point_products pp
            JOIN products p ON pp.product_id = p.id
            ORDER BY pp.created_at DESC
        `);
        
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取积分商品失败' });
    }
});

app.post('/api/point-products', isAdmin, async (req, res) => {
    const { product_id, required_points, required_cash, max_purchase_limit } = req.body;
    
    if (!product_id || required_points === undefined || required_points < 0) {
        return res.status(400).json({ error: '商品ID和所需积分是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        const existing = await getQuery('SELECT * FROM point_products WHERE product_id = ?', [product_id]);
        if (existing) {
            return res.status(400).json({ error: '该商品已配置到积分商城' });
        }

        const result = await runQuery(`
            INSERT INTO point_products (product_id, required_points, required_cash, max_purchase_limit)
            VALUES (?, ?, ?, ?)
        `, [
            product_id, 
            parseInt(required_points), 
            parseFloat(required_cash) || 0, 
            parseInt(max_purchase_limit) || 0
        ]);

        res.json({ 
            success: true, 
            point_product_id: result.lastID 
        });
    } catch (error) {
        res.status(500).json({ error: '添加积分商品失败' });
    }
});

app.put('/api/point-products/:id', isAdmin, async (req, res) => {
    const { required_points, required_cash, max_purchase_limit, is_active } = req.body;
    const pointProductId = req.params.id;

    try {
        const existing = await getQuery('SELECT * FROM point_products WHERE id = ?', [pointProductId]);
        if (!existing) {
            return res.status(404).json({ error: '积分商品配置不存在' });
        }

        await runQuery(`
            UPDATE point_products 
            SET required_points = ?, required_cash = ?, max_purchase_limit = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [
            required_points !== undefined ? parseInt(required_points) : existing.required_points,
            required_cash !== undefined ? parseFloat(required_cash) : existing.required_cash,
            max_purchase_limit !== undefined ? parseInt(max_purchase_limit) : existing.max_purchase_limit,
            is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
            pointProductId
        ]);

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '更新积分商品失败' });
    }
});

app.delete('/api/point-products/:id', isAdmin, async (req, res) => {
    const pointProductId = req.params.id;

    try {
        const result = await runQuery('DELETE FROM point_products WHERE id = ?', [pointProductId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '积分商品配置不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除积分商品失败' });
    }
});

app.get('/api/point-products/:productId', isAdmin, async (req, res) => {
    const productId = req.params.productId;

    try {
        const pointProduct = await getQuery(`
            SELECT pp.*, p.name, p.image, p.stock, p.price as original_price
            FROM point_products pp
            JOIN products p ON pp.product_id = p.id
            WHERE pp.product_id = ?
        `, [productId]);

        if (!pointProduct) {
            return res.status(404).json({ error: '该商品未配置到积分商城' });
        }

        res.json(pointProduct);
    } catch (error) {
        res.status(500).json({ error: '获取积分商品配置失败' });
    }
});

app.post('/api/point-products/product/:id', isAdmin, async (req, res) => {
    const productId = req.params.id;
    const { required_points, max_purchase_limit } = req.body;
    
    if (required_points === undefined || required_points < 0) {
        return res.status(400).json({ error: '所需积分是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        const existing = await getQuery('SELECT * FROM point_products WHERE product_id = ?', [productId]);
        if (existing) {
            return res.status(400).json({ error: '该商品已配置到积分商城，请使用更新接口' });
        }

        const result = await runQuery(`
            INSERT INTO point_products (product_id, required_points, required_cash, max_purchase_limit)
            VALUES (?, ?, 0, ?)
        `, [
            productId, 
            parseInt(required_points), 
            parseInt(max_purchase_limit) || 0
        ]);

        res.json({ 
            success: true, 
            point_product_id: result.lastID 
        });
    } catch (error) {
        res.status(500).json({ error: '添加积分商品失败' });
    }
});

app.put('/api/point-products/product/:id', isAdmin, async (req, res) => {
    const productId = req.params.id;
    const { required_points, max_purchase_limit, is_active } = req.body;

    try {
        let existing = await getQuery('SELECT * FROM point_products WHERE product_id = ?', [productId]);
        
        if (!existing) {
            const product = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
            if (!product) {
                return res.status(404).json({ error: '商品不存在' });
            }
            
            if (required_points === undefined || required_points < 0) {
                return res.status(400).json({ error: '所需积分是必填项' });
            }
            
            const result = await runQuery(`
                INSERT INTO point_products (product_id, required_points, required_cash, max_purchase_limit, is_active)
                VALUES (?, ?, 0, ?, ?)
            `, [
                productId, 
                parseInt(required_points), 
                parseInt(max_purchase_limit) || 0,
                is_active !== undefined ? (is_active ? 1 : 0) : 1
            ]);

            return res.json({ 
                success: true, 
                point_product_id: result.lastID,
                created: true
            });
        }

        await runQuery(`
            UPDATE point_products 
            SET required_points = ?, max_purchase_limit = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
            WHERE product_id = ?
        `, [
            required_points !== undefined ? parseInt(required_points) : existing.required_points,
            max_purchase_limit !== undefined ? parseInt(max_purchase_limit) : existing.max_purchase_limit,
            is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active,
            productId
        ]);

        res.json({ success: true, updated: true });
    } catch (error) {
        res.status(500).json({ error: '更新积分商品失败' });
    }
});

app.delete('/api/point-products/product/:id', isAdmin, async (req, res) => {
    const productId = req.params.id;

    try {
        const result = await runQuery('DELETE FROM point_products WHERE product_id = ?', [productId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '积分商品配置不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除积分商品失败' });
    }
});

app.get('/api/products/available-for-points', isAdmin, async (req, res) => {
    try {
        const products = await allQuery(`
            SELECT p.* 
            FROM products p
            WHERE p.id NOT IN (SELECT product_id FROM point_products)
            ORDER BY p.created_at DESC
        `);
        
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取可配置商品失败' });
    }
});

app.post('/api/point-exchange', isAuthenticated, async (req, res) => {
    const { point_product_id, quantity } = req.body;
    
    if (!point_product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '积分商品ID和数量是必填项' });
    }

    try {
        const pointProduct = await getQuery(`
            SELECT pp.*, p.name, p.image, p.stock, p.price as original_price, p.description
            FROM point_products pp
            JOIN products p ON pp.product_id = p.id
            WHERE pp.id = ? AND pp.is_active = 1
        `, [point_product_id]);

        if (!pointProduct) {
            return res.status(404).json({ error: '积分商品不存在或已下架' });
        }

        if (pointProduct.stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const userPurchaseCount = await getQuery(`
            SELECT SUM(quantity) as total
            FROM point_exchange_records
            WHERE user_id = ? AND point_product_id = ?
        `, [req.session.userId, point_product_id]);

        const alreadyPurchased = userPurchaseCount.total || 0;
        if (pointProduct.max_purchase_limit > 0 && alreadyPurchased + quantity > pointProduct.max_purchase_limit) {
            return res.status(400).json({ 
                error: `超过限购次数，该商品每人限购${pointProduct.max_purchase_limit}件，您已购买${alreadyPurchased}件` 
            });
        }

        const totalPointsNeeded = pointProduct.required_points * quantity;
        const availablePoints = await getAvailablePoints(req.session.userId);
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        let pointsToUse = 0;
        let cashToPay = 0;

        if (availablePoints >= totalPointsNeeded) {
            pointsToUse = totalPointsNeeded;
            cashToPay = 0;
        } else {
            pointsToUse = availablePoints;
            const pointsShortage = totalPointsNeeded - availablePoints;
            cashToPay = pointsShortage * 0.1;

            if (user.balance < cashToPay) {
                return res.status(400).json({ 
                    error: `积分不足且余额不足！需要积分: ${totalPointsNeeded}，当前积分: ${availablePoints}，需补充现金: ¥${cashToPay.toFixed(2)}，当前余额: ¥${user.balance.toFixed(2)}`,
                    required_points: totalPointsNeeded,
                    current_points: availablePoints,
                    required_cash: cashToPay,
                    current_balance: user.balance
                });
            }
        }

        const totalOrderPrice = (pointsToUse * 0.1) + cashToPay;

        await runQuery('BEGIN TRANSACTION');

        try {
            if (pointsToUse > 0) {
                const pointsSuccess = await usePoints(
                    req.session.userId, 
                    pointsToUse, 
                    `兑换${pointProduct.name}消耗积分`, 
                    'exchange',
                    null
                );
                if (!pointsSuccess) {
                    throw new Error('积分扣除失败');
                }
            }

            if (cashToPay > 0) {
                await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [cashToPay, req.session.userId]);
            }

            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [quantity, pointProduct.product_id]);

            const orderResult = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                VALUES (?, ?, ?, ?, 'paid')
            `, [
                req.session.userId, 
                pointProduct.product_id, 
                quantity, 
                totalOrderPrice
            ]);

            const exchangeResult = await runQuery(`
                INSERT INTO point_exchange_records (user_id, point_product_id, product_id, points_used, cash_paid, quantity, order_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [
                req.session.userId,
                point_product_id,
                pointProduct.product_id,
                pointsToUse,
                cashToPay,
                quantity,
                orderResult.lastID
            ]);

            if (pointsToUse > 0) {
                const latestTransaction = await getQuery(`
                    SELECT id FROM point_transactions 
                    WHERE user_id = ? AND reference_type = 'exchange' AND reference_id IS NULL
                    ORDER BY created_at DESC 
                    LIMIT 1
                `, [req.session.userId]);
                
                if (latestTransaction) {
                    await runQuery(`
                        UPDATE point_transactions 
                        SET reference_id = ? 
                        WHERE id = ?
                    `, [exchangeResult.lastID, latestTransaction.id]);
                }
            }

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            const newAvailablePoints = await getAvailablePoints(req.session.userId);

            let message = '兑换成功！';
            if (pointsToUse < totalPointsNeeded) {
                message = `兑换成功！使用积分: ${pointsToUse}，补充现金: ¥${cashToPay.toFixed(2)}`;
            }

            res.json({
                success: true,
                order_id: orderResult.lastID,
                exchange_id: exchangeResult.lastID,
                points_used: pointsToUse,
                cash_paid: cashToPay,
                total_points_needed: totalPointsNeeded,
                message: message,
                new_balance: updatedUser.balance,
                available_points: newAvailablePoints
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Exchange error:', error);
        res.status(500).json({ error: error.message || '兑换失败' });
    }
});

app.get('/api/points/exchange-records', isAuthenticated, async (req, res) => {
    try {
        const records = await allQuery(`
            SELECT per.*, p.name as product_name, p.image as product_image, o.status as order_status
            FROM point_exchange_records per
            JOIN products p ON per.product_id = p.id
            LEFT JOIN orders o ON per.order_id = o.id
            WHERE per.user_id = ?
            ORDER BY per.created_at DESC
        `, [req.session.userId]);
        
        res.json(records);
    } catch (error) {
        res.status(500).json({ error: '获取兑换记录失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
