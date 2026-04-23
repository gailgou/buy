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

app.get('/api/products/search', async (req, res) => {
    try {
        const { keyword } = req.query;
        
        if (!keyword || keyword.trim() === '') {
            const products = await allQuery('SELECT * FROM products ORDER BY created_at DESC');
            return res.json(products);
        }

        const searchKeyword = `%${keyword.trim()}%`;
        const products = await allQuery(`
            SELECT * FROM products 
            WHERE name LIKE ? OR description LIKE ?
            ORDER BY created_at DESC
        `, [searchKeyword, searchKeyword]);

        res.json(products);
    } catch (error) {
        console.error('Search error:', error);
        res.status(500).json({ error: '搜索失败' });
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

app.get('/api/hot-keywords', isAdmin, async (req, res) => {
    try {
        const keywords = await allQuery(`
            SELECT * FROM hot_keywords 
            ORDER BY sort_order ASC, created_at ASC
        `);
        res.json(keywords);
    } catch (error) {
        res.status(500).json({ error: '获取热词列表失败' });
    }
});

app.get('/api/hot-keywords/active', async (req, res) => {
    try {
        const keywords = await allQuery(`
            SELECT * FROM hot_keywords 
            WHERE is_active = 1 
            ORDER BY sort_order ASC, created_at ASC
        `);
        res.json(keywords);
    } catch (error) {
        res.status(500).json({ error: '获取热词列表失败' });
    }
});

app.post('/api/hot-keywords', isAdmin, async (req, res) => {
    const { keyword, sort_order } = req.body;
    
    if (!keyword || keyword.trim() === '') {
        return res.status(400).json({ error: '热词不能为空' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO hot_keywords (keyword, sort_order, is_active)
            VALUES (?, ?, 1)
        `, [keyword.trim(), parseInt(sort_order) || 0]);

        res.json({ success: true, id: result.lastID });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '该热词已存在' });
        } else {
            res.status(500).json({ error: '添加热词失败' });
        }
    }
});

app.put('/api/hot-keywords/:id', isAdmin, async (req, res) => {
    const { id } = req.params;
    const { keyword, sort_order, is_active } = req.body;

    try {
        const existingKeyword = await getQuery('SELECT * FROM hot_keywords WHERE id = ?', [id]);
        if (!existingKeyword) {
            return res.status(404).json({ error: '热词不存在' });
        }

        await runQuery(`
            UPDATE hot_keywords 
            SET keyword = ?, sort_order = ?, is_active = ?
            WHERE id = ?
        `, [
            keyword !== undefined ? keyword.trim() : existingKeyword.keyword,
            sort_order !== undefined ? parseInt(sort_order) : existingKeyword.sort_order,
            is_active !== undefined ? (is_active ? 1 : 0) : existingKeyword.is_active,
            id
        ]);

        res.json({ success: true });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '该热词已存在' });
        } else {
            res.status(500).json({ error: '更新热词失败' });
        }
    }
});

app.delete('/api/hot-keywords/:id', isAdmin, async (req, res) => {
    const { id } = req.params;

    try {
        const result = await runQuery('DELETE FROM hot_keywords WHERE id = ?', [id]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '热词不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除热词失败' });
    }
});

app.get('/api/gray-keywords', isAdmin, async (req, res) => {
    try {
        const keywords = await allQuery(`
            SELECT * FROM gray_keywords 
            ORDER BY sort_order ASC, created_at ASC
        `);
        res.json(keywords);
    } catch (error) {
        res.status(500).json({ error: '获取灰词列表失败' });
    }
});

app.get('/api/gray-keywords/active', async (req, res) => {
    try {
        const keywords = await allQuery(`
            SELECT * FROM gray_keywords 
            WHERE is_active = 1 
            ORDER BY sort_order ASC, created_at ASC
        `);
        res.json(keywords);
    } catch (error) {
        res.status(500).json({ error: '获取灰词列表失败' });
    }
});

app.post('/api/gray-keywords', isAdmin, async (req, res) => {
    const { keyword, sort_order } = req.body;
    
    if (!keyword || keyword.trim() === '') {
        return res.status(400).json({ error: '灰词不能为空' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO gray_keywords (keyword, sort_order, is_active)
            VALUES (?, ?, 1)
        `, [keyword.trim(), parseInt(sort_order) || 0]);

        res.json({ success: true, id: result.lastID });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '该灰词已存在' });
        } else {
            res.status(500).json({ error: '添加灰词失败' });
        }
    }
});

app.put('/api/gray-keywords/:id', isAdmin, async (req, res) => {
    const { id } = req.params;
    const { keyword, sort_order, is_active } = req.body;

    try {
        const existingKeyword = await getQuery('SELECT * FROM gray_keywords WHERE id = ?', [id]);
        if (!existingKeyword) {
            return res.status(404).json({ error: '灰词不存在' });
        }

        await runQuery(`
            UPDATE gray_keywords 
            SET keyword = ?, sort_order = ?, is_active = ?
            WHERE id = ?
        `, [
            keyword !== undefined ? keyword.trim() : existingKeyword.keyword,
            sort_order !== undefined ? parseInt(sort_order) : existingKeyword.sort_order,
            is_active !== undefined ? (is_active ? 1 : 0) : existingKeyword.is_active,
            id
        ]);

        res.json({ success: true });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '该灰词已存在' });
        } else {
            res.status(500).json({ error: '更新灰词失败' });
        }
    }
});

app.delete('/api/gray-keywords/:id', isAdmin, async (req, res) => {
    const { id } = req.params;

    try {
        const result = await runQuery('DELETE FROM gray_keywords WHERE id = ?', [id]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '灰词不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除灰词失败' });
    }
});

app.get('/api/search-history', async (req, res) => {
    try {
        let historyItems;
        
        if (req.session && req.session.userId) {
            historyItems = await allQuery(`
                SELECT DISTINCT keyword, MAX(searched_at) as last_search
                FROM search_history 
                WHERE user_id = ?
                GROUP BY keyword
                ORDER BY last_search DESC
                LIMIT 10
            `, [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            historyItems = await allQuery(`
                SELECT DISTINCT keyword, MAX(searched_at) as last_search
                FROM search_history 
                WHERE session_id = ?
                GROUP BY keyword
                ORDER BY last_search DESC
                LIMIT 10
            `, [req.session.sessionId]);
        } else {
            historyItems = [];
        }

        res.json(historyItems);
    } catch (error) {
        console.error('Get search history error:', error);
        res.status(500).json({ error: '获取搜索历史失败' });
    }
});

app.post('/api/search-history', async (req, res) => {
    const { keyword } = req.body;
    
    if (!keyword || keyword.trim() === '') {
        return res.status(400).json({ error: '搜索关键词不能为空' });
    }

    const trimmedKeyword = keyword.trim();

    try {
        if (!req.session.sessionId) {
            req.session.sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        }

        const userId = req.session && req.session.userId ? req.session.userId : null;
        const sessionId = req.session.sessionId;

        if (userId) {
            await runQuery(`
                DELETE FROM search_history 
                WHERE user_id = ? AND keyword = ?
            `, [userId, trimmedKeyword]);
        } else {
            await runQuery(`
                DELETE FROM search_history 
                WHERE session_id = ? AND keyword = ?
            `, [sessionId, trimmedKeyword]);
        }

        await runQuery(`
            INSERT INTO search_history (keyword, user_id, session_id)
            VALUES (?, ?, ?)
        `, [trimmedKeyword, userId, sessionId]);

        let historyCount;
        if (userId) {
            historyCount = await getQuery(`
                SELECT COUNT(DISTINCT keyword) as count 
                FROM search_history 
                WHERE user_id = ?
            `, [userId]);
        } else {
            historyCount = await getQuery(`
                SELECT COUNT(DISTINCT keyword) as count 
                FROM search_history 
                WHERE session_id = ?
            `, [sessionId]);
        }

        if (historyCount.count > 10) {
            if (userId) {
                const oldKeywords = await allQuery(`
                    SELECT keyword 
                    FROM search_history 
                    WHERE user_id = ?
                    GROUP BY keyword
                    ORDER BY MAX(searched_at) ASC
                    LIMIT ?
                `, [userId, historyCount.count - 10]);

                for (const item of oldKeywords) {
                    await runQuery(`
                        DELETE FROM search_history 
                        WHERE user_id = ? AND keyword = ?
                    `, [userId, item.keyword]);
                }
            } else {
                const oldKeywords = await allQuery(`
                    SELECT keyword 
                    FROM search_history 
                    WHERE session_id = ?
                    GROUP BY keyword
                    ORDER BY MAX(searched_at) ASC
                    LIMIT ?
                `, [sessionId, historyCount.count - 10]);

                for (const item of oldKeywords) {
                    await runQuery(`
                        DELETE FROM search_history 
                        WHERE session_id = ? AND keyword = ?
                    `, [sessionId, item.keyword]);
                }
            }
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Add search history error:', error);
        res.status(500).json({ error: '保存搜索历史失败' });
    }
});

app.delete('/api/search-history', async (req, res) => {
    try {
        if (req.session && req.session.userId) {
            await runQuery('DELETE FROM search_history WHERE user_id = ?', [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            await runQuery('DELETE FROM search_history WHERE session_id = ?', [req.session.sessionId]);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Clear search history error:', error);
        res.status(500).json({ error: '清空搜索历史失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
