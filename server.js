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

async function resolveUserIds(inputStr) {
    if (!inputStr || inputStr.trim() === '') {
        return null;
    }
    
    const items = inputStr.split(',').map(item => item.trim()).filter(item => item);
    const userIds = new Set();
    
    for (const item of items) {
        if (/^\d+$/.test(item)) {
            const userId = parseInt(item);
            const user = await getQuery('SELECT id FROM users WHERE id = ?', [userId]);
            if (user) {
                userIds.add(userId);
            }
        } else {
            const user = await getQuery('SELECT id FROM users WHERE username = ?', [item]);
            if (user) {
                userIds.add(user.id);
            }
        }
    }
    
    return userIds.size > 0 ? Array.from(userIds).join(',') : null;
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

            await updateTaskProgress(req.session.userId, 'order_products', order.quantity);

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

            await updateTaskProgress(req.session.userId, 'order_products', quantity);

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

            let totalQuantity = 0;
            for (const item of cartItems) {
                totalQuantity += item.quantity;
            }
            await updateTaskProgress(req.session.userId, 'order_products', totalQuantity);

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

function getTodayRange() {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    return { start: start.toISOString(), end: end.toISOString() };
}

function isToday(dateStr) {
    if (!dateStr) return false;
    const taskDate = new Date(dateStr);
    const now = new Date();
    return taskDate.getFullYear() === now.getFullYear() &&
           taskDate.getMonth() === now.getMonth() &&
           taskDate.getDate() === now.getDate();
}

async function recordUserActivity(userId, activityType, productId = null, duration = 0) {
    await runQuery(`
        INSERT INTO user_activity (user_id, activity_type, product_id, duration_seconds, created_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    `, [userId, activityType, productId, duration]);
}

async function updateTaskProgress(userId, taskType, increment = 1) {
    const tasks = await allQuery(`
        SELECT t.*, ut.id as user_task_id, ut.progress, ut.status, ut.last_complete_time, ut.next_available_time
        FROM tasks t
        LEFT JOIN user_tasks ut ON t.id = ut.task_id AND ut.user_id = ?
        WHERE t.task_type = ? AND t.is_active = 1
    `, [userId, taskType]);

    const now = new Date();
    for (const task of tasks) {
        let shouldUpdate = true;

        if (task.task_category === 'daily') {
            if (task.refresh_interval && task.refresh_interval > 0) {
                if (task.next_available_time && new Date(task.next_available_time) > now) {
                    shouldUpdate = false;
                }
            } else {
                if (isToday(task.last_complete_time)) {
                    shouldUpdate = false;
                }
            }
        } else if (task.task_category === 'period') {
            if (task.valid_from && new Date(task.valid_from) > now) {
                shouldUpdate = false;
            }
            if (task.valid_to && new Date(task.valid_to) < now) {
                shouldUpdate = false;
            }
            if (task.status === 'completed' || task.status === 'claimed') {
                shouldUpdate = false;
            }
        } else if (task.task_category === 'exclusive') {
            if (task.target_user_ids) {
                const targetUsers = task.target_user_ids.split(',').map(id => parseInt(id.trim()));
                if (!targetUsers.includes(userId)) {
                    shouldUpdate = false;
                }
            }
            if (task.status === 'completed' || task.status === 'claimed') {
                shouldUpdate = false;
            }
        }

        if (!shouldUpdate) continue;

        const currentProgress = task.progress || 0;
        const newProgress = currentProgress + increment;
        const isCompleted = newProgress >= task.target_count;

        if (task.user_task_id) {
            await runQuery(`
                UPDATE user_tasks 
                SET progress = ?, status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [newProgress, isCompleted ? 'completed' : 'in_progress', task.user_task_id]);
        } else {
            await runQuery(`
                INSERT INTO user_tasks (user_id, task_id, progress, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            `, [userId, task.id, newProgress, isCompleted ? 'completed' : 'in_progress']);
        }
    }
}

async function checkBrowseDurationTask(userId) {
    const tasks = await allQuery(`
        SELECT t.*, ut.id as user_task_id, ut.progress, ut.status, ut.last_complete_time, ut.next_available_time
        FROM tasks t
        LEFT JOIN user_tasks ut ON t.id = ut.task_id AND ut.user_id = ?
        WHERE t.task_type = 'browse_duration' AND t.is_active = 1
    `, [userId]);

    const now = new Date();
    const today = getTodayRange();

    for (const task of tasks) {
        let shouldUpdate = true;

        if (task.task_category === 'daily') {
            if (task.refresh_interval && task.refresh_interval > 0) {
                if (task.next_available_time && new Date(task.next_available_time) > now) {
                    shouldUpdate = false;
                }
            } else {
                if (isToday(task.last_complete_time)) {
                    shouldUpdate = false;
                }
            }
        } else if (task.task_category === 'period') {
            if (task.valid_from && new Date(task.valid_from) > now) {
                shouldUpdate = false;
            }
            if (task.valid_to && new Date(task.valid_to) < now) {
                shouldUpdate = false;
            }
            if (task.status === 'completed' || task.status === 'claimed') {
                shouldUpdate = false;
            }
        } else if (task.task_category === 'exclusive') {
            if (task.target_user_ids) {
                const targetUsers = task.target_user_ids.split(',').map(id => parseInt(id.trim()));
                if (!targetUsers.includes(userId)) {
                    shouldUpdate = false;
                }
            }
            if (task.status === 'completed' || task.status === 'claimed') {
                shouldUpdate = false;
            }
        }

        if (!shouldUpdate) continue;

        const startTime = task.task_category === 'daily' ? today.start : 
                          (task.created_at || task.valid_from || new Date(0).toISOString());
        
        const durationResult = await getQuery(`
            SELECT SUM(duration_seconds) as total_duration
            FROM user_activity
            WHERE user_id = ? AND activity_type = 'browse' AND created_at >= ?
        `, [userId, startTime]);

        const totalDuration = durationResult.total_duration || 0;
        const isCompleted = totalDuration >= task.target_count;

        if (task.user_task_id) {
            await runQuery(`
                UPDATE user_tasks 
                SET progress = ?, status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [totalDuration, isCompleted ? 'completed' : 'in_progress', task.user_task_id]);
        } else {
            await runQuery(`
                INSERT INTO user_tasks (user_id, task_id, progress, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            `, [userId, task.id, totalDuration, isCompleted ? 'completed' : 'in_progress']);
        }
    }
}

app.get('/api/admin/tasks', isAdmin, async (req, res) => {
    try {
        const tasks = await allQuery(`
            SELECT * FROM tasks ORDER BY sort_order ASC, created_at DESC
        `);
        res.json(tasks);
    } catch (error) {
        console.error('Get tasks error:', error);
        res.status(500).json({ error: '获取任务列表失败' });
    }
});

app.get('/api/admin/tasks/:id', isAdmin, async (req, res) => {
    try {
        const task = await getQuery('SELECT * FROM tasks WHERE id = ?', [req.params.id]);
        if (!task) {
            return res.status(404).json({ error: '任务不存在' });
        }
        res.json(task);
    } catch (error) {
        res.status(500).json({ error: '获取任务详情失败' });
    }
});

app.post('/api/admin/tasks', isAdmin, async (req, res) => {
    const { 
        name, description, task_category, task_type, 
        reward_amount, refresh_interval, valid_from, valid_to,
        target_user_ids, target_count, sort_order, is_active
    } = req.body;

    if (!name || !task_category || !task_type) {
        return res.status(400).json({ error: '任务名称、分类和类型是必填项' });
    }

    if (reward_amount === undefined || reward_amount < 0) {
        return res.status(400).json({ error: '请输入有效的奖励金额' });
    }

    try {
        const resolvedUserIds = await resolveUserIds(target_user_ids);

        const result = await runQuery(`
            INSERT INTO tasks (
                name, description, task_category, task_type, reward_amount,
                refresh_interval, valid_from, valid_to, target_user_ids,
                target_count, sort_order, is_active, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `, [
            name, description || '', task_category, task_type, parseFloat(reward_amount) || 0,
            parseInt(refresh_interval) || 0, valid_from || null, valid_to || null,
            resolvedUserIds, parseInt(target_count) || 1,
            parseInt(sort_order) || 0, is_active === undefined ? 1 : (is_active ? 1 : 0)
        ]);

        res.json({ success: true, task_id: result.lastID });
    } catch (error) {
        console.error('Create task error:', error);
        res.status(500).json({ error: '创建任务失败' });
    }
});

app.put('/api/admin/tasks/:id', isAdmin, async (req, res) => {
    const taskId = req.params.id;
    const { 
        name, description, task_category, task_type, 
        reward_amount, refresh_interval, valid_from, valid_to,
        target_user_ids, target_count, sort_order, is_active
    } = req.body;

    try {
        const existingTask = await getQuery('SELECT * FROM tasks WHERE id = ?', [taskId]);
        if (!existingTask) {
            return res.status(404).json({ error: '任务不存在' });
        }

        let resolvedUserIds = existingTask.target_user_ids;
        if (target_user_ids !== undefined) {
            resolvedUserIds = await resolveUserIds(target_user_ids);
        }

        await runQuery(`
            UPDATE tasks SET 
                name = ?, description = ?, task_category = ?, task_type = ?, 
                reward_amount = ?, refresh_interval = ?, valid_from = ?, valid_to = ?,
                target_user_ids = ?, target_count = ?, sort_order = ?, is_active = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [
            name || existingTask.name,
            description !== undefined ? description : existingTask.description,
            task_category || existingTask.task_category,
            task_type || existingTask.task_type,
            reward_amount !== undefined ? parseFloat(reward_amount) : existingTask.reward_amount,
            refresh_interval !== undefined ? parseInt(refresh_interval) : existingTask.refresh_interval,
            valid_from !== undefined ? valid_from : existingTask.valid_from,
            valid_to !== undefined ? valid_to : existingTask.valid_to,
            resolvedUserIds,
            target_count !== undefined ? parseInt(target_count) : existingTask.target_count,
            sort_order !== undefined ? parseInt(sort_order) : existingTask.sort_order,
            is_active !== undefined ? (is_active ? 1 : 0) : existingTask.is_active,
            taskId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update task error:', error);
        res.status(500).json({ error: '更新任务失败' });
    }
});

app.delete('/api/admin/tasks/:id', isAdmin, async (req, res) => {
    try {
        const result = await runQuery('DELETE FROM tasks WHERE id = ?', [req.params.id]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '任务不存在' });
        }
        await runQuery('DELETE FROM user_tasks WHERE task_id = ?', [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除任务失败' });
    }
});

app.get('/api/tasks', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        const now = new Date();

        await checkBrowseDurationTask(userId);

        const allTasks = await allQuery(`
            SELECT 
                t.*,
                ut.progress,
                ut.status as user_status,
                ut.last_complete_time,
                ut.next_available_time
            FROM tasks t
            LEFT JOIN user_tasks ut ON t.id = ut.task_id AND ut.user_id = ?
            WHERE t.is_active = 1
            ORDER BY t.sort_order ASC, t.created_at DESC
        `, [userId]);

        const tasksByCategory = {
            daily: [],
            period: [],
            exclusive: []
        };

        for (const task of allTasks) {
            let taskStatus = 'available';
            let canClaim = false;
            let nextAvailableTime = null;

            if (task.task_category === 'daily') {
                if (task.refresh_interval && task.refresh_interval > 0) {
                    if (task.next_available_time && new Date(task.next_available_time) > now) {
                        taskStatus = 'cooling';
                        nextAvailableTime = task.next_available_time;
                    } else if (task.user_status === 'completed' || task.user_status === 'claimed') {
                        taskStatus = 'completed';
                        canClaim = task.user_status === 'completed';
                    }
                } else {
                    if (isToday(task.last_complete_time)) {
                        if (task.user_status === 'completed') {
                            taskStatus = 'completed';
                            canClaim = true;
                        } else if (task.user_status === 'claimed') {
                            taskStatus = 'claimed';
                        }
                    } else if (task.user_status === 'in_progress') {
                        taskStatus = 'in_progress';
                    }
                }
            } else if (task.task_category === 'period') {
                let isInPeriod = true;
                if (task.valid_from && new Date(task.valid_from) > now) {
                    isInPeriod = false;
                    taskStatus = 'not_started';
                }
                if (task.valid_to && new Date(task.valid_to) < now) {
                    isInPeriod = false;
                    taskStatus = 'expired';
                }

                if (isInPeriod) {
                    if (task.user_status === 'claimed') {
                        taskStatus = 'claimed';
                    } else if (task.user_status === 'completed') {
                        taskStatus = 'completed';
                        canClaim = true;
                    } else if (task.user_status === 'in_progress') {
                        taskStatus = 'in_progress';
                    }
                }
            } else if (task.task_category === 'exclusive') {
                let isEligible = true;
                if (task.target_user_ids) {
                    const targetUsers = task.target_user_ids.split(',').map(id => parseInt(id.trim()));
                    if (!targetUsers.includes(userId)) {
                        isEligible = false;
                    }
                }

                if (!isEligible) continue;

                if (task.user_status === 'claimed') {
                    taskStatus = 'claimed';
                } else if (task.user_status === 'completed') {
                    taskStatus = 'completed';
                    canClaim = true;
                } else if (task.user_status === 'in_progress') {
                    taskStatus = 'in_progress';
                }
            }

            tasksByCategory[task.task_category].push({
                ...task,
                display_status: taskStatus,
                can_claim: canClaim,
                next_available_time: nextAvailableTime
            });
        }

        res.json(tasksByCategory);
    } catch (error) {
        console.error('Get user tasks error:', error);
        res.status(500).json({ error: '获取任务列表失败' });
    }
});

app.post('/api/tasks/signin', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        const today = getTodayRange();

        const existingSignin = await getQuery(`
            SELECT * FROM user_activity 
            WHERE user_id = ? AND activity_type = 'signin' 
            AND created_at >= ? AND created_at <= ?
        `, [userId, today.start, today.end]);

        if (existingSignin) {
            return res.status(400).json({ error: '今日已签到' });
        }

        await recordUserActivity(userId, 'signin');
        await updateTaskProgress(userId, 'signin');

        res.json({ success: true, message: '签到成功' });
    } catch (error) {
        console.error('Signin error:', error);
        res.status(500).json({ error: '签到失败' });
    }
});

app.post('/api/tasks/browse', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        const { product_id, duration } = req.body;

        if (duration && duration > 0) {
            await recordUserActivity(userId, 'browse', product_id || null, parseInt(duration));
            await checkBrowseDurationTask(userId);
        }

        if (product_id) {
            await updateTaskProgress(userId, 'browse_products');
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Record browse error:', error);
        res.status(500).json({ error: '记录浏览失败' });
    }
});

app.post('/api/tasks/claim/:id', isAuthenticated, async (req, res) => {
    const userId = req.session.userId;
    const taskId = req.params.id;

    try {
        const task = await getQuery('SELECT * FROM tasks WHERE id = ? AND is_active = 1', [taskId]);
        if (!task) {
            return res.status(404).json({ error: '任务不存在或已下架' });
        }

        const userTask = await getQuery(`
            SELECT * FROM user_tasks WHERE user_id = ? AND task_id = ?
        `, [userId, taskId]);

        if (!userTask || userTask.status !== 'completed') {
            return res.status(400).json({ error: '任务未完成，无法领取奖励' });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery(`
                UPDATE users SET balance = balance + ? WHERE id = ?
            `, [task.reward_amount, userId]);

            const now = new Date();
            let nextAvailableTime = null;
            if (task.task_category === 'daily' && task.refresh_interval && task.refresh_interval > 0) {
                nextAvailableTime = new Date(now.getTime() + task.refresh_interval * 60 * 1000).toISOString();
            }

            await runQuery(`
                UPDATE user_tasks 
                SET status = 'claimed', last_complete_time = CURRENT_TIMESTAMP, 
                    next_available_time = ?, progress = 0, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `, [nextAvailableTime, userTask.id]);

            await runQuery(`
                INSERT INTO task_rewards (user_id, task_id, task_name, reward_amount, created_at)
                VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            `, [userId, taskId, task.name, task.reward_amount]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [userId]);

            res.json({
                success: true,
                reward_amount: task.reward_amount,
                new_balance: updatedUser.balance,
                message: `领取成功！获得 ¥${task.reward_amount}`
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Claim reward error:', error);
        res.status(500).json({ error: '领取奖励失败' });
    }
});

app.get('/api/tasks/rewards', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        const { page = 1, pageSize = 20 } = req.query;
        const offset = (parseInt(page) - 1) * parseInt(pageSize);

        const countResult = await getQuery(`
            SELECT COUNT(*) as total FROM task_rewards WHERE user_id = ?
        `, [userId]);

        const rewards = await allQuery(`
            SELECT * FROM task_rewards 
            WHERE user_id = ? 
            ORDER BY created_at DESC 
            LIMIT ? OFFSET ?
        `, [userId, parseInt(pageSize), offset]);

        const totalResult = await getQuery(`
            SELECT SUM(reward_amount) as total_earned FROM task_rewards WHERE user_id = ?
        `, [userId]);

        res.json({
            rewards,
            pagination: {
                page: parseInt(page),
                pageSize: parseInt(pageSize),
                total: countResult.total,
                totalPages: Math.ceil(countResult.total / parseInt(pageSize))
            },
            total_earned: totalResult.total_earned || 0
        });
    } catch (error) {
        console.error('Get rewards error:', error);
        res.status(500).json({ error: '获取奖励记录失败' });
    }
});

app.get('/api/tasks/signin/status', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        const today = getTodayRange();

        const existingSignin = await getQuery(`
            SELECT * FROM user_activity 
            WHERE user_id = ? AND activity_type = 'signin' 
            AND created_at >= ? AND created_at <= ?
        `, [userId, today.start, today.end]);

        res.json({
            has_signed_in: !!existingSignin,
            signin_time: existingSignin ? existingSignin.created_at : null
        });
    } catch (error) {
        res.status(500).json({ error: '获取签到状态失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
