const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const { runQuery, getQuery, allQuery, formatDate, addHours } = require('./database');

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
        const orders = await allQuery(`
            SELECT o.*, p.name as product_name, p.image as product_image, p.price as product_price,
                   go.id as group_order_id, go.status as group_order_status, go.required_people, go.current_people
            FROM orders o
            JOIN products p ON o.product_id = p.id
            LEFT JOIN group_participants gp ON o.id = gp.order_id
            LEFT JOIN group_orders go ON gp.group_order_id = go.id
            WHERE o.user_id = ?
            ORDER BY o.created_at DESC
        `, [req.session.userId]);

        res.json(orders);
    } catch (error) {
        console.error('Get orders error:', error);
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

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function checkExpiredGroupOrders() {
    try {
        const now = formatDate(new Date());
        
        const expiredGroups = await allQuery(`
            SELECT go.*, gd.group_price, gd.required_people
            FROM group_orders go
            JOIN group_deals gd ON go.deal_id = gd.id
            WHERE go.status = 'pending' AND go.expire_time <= ?
        `, [now]);

        for (const group of expiredGroups) {
            await runQuery('BEGIN TRANSACTION');
            try {
                const participants = await allQuery(`
                    SELECT gp.*, u.id as user_id, o.total_price
                    FROM group_participants gp
                    JOIN users u ON gp.user_id = u.id
                    LEFT JOIN orders o ON gp.order_id = o.id
                    WHERE gp.group_order_id = ? AND gp.status = 'paid'
                `, [group.id]);

                for (const participant of participants) {
                    if (participant.total_price > 0) {
                        await runQuery('UPDATE users SET balance = balance + ? WHERE id = ?', 
                            [participant.total_price, participant.user_id]);
                    }
                    if (participant.order_id) {
                        await runQuery('UPDATE orders SET status = ? WHERE id = ?', ['refunded', participant.order_id]);
                    }
                }

                await runQuery('UPDATE group_participants SET status = ? WHERE group_order_id = ?', ['refunded', group.id]);
                await runQuery('UPDATE group_orders SET status = ? WHERE id = ?', ['failed', group.id]);

                await runQuery('COMMIT');
                console.log(`拼团单 ${group.id} 已过期，已自动退款`);
            } catch (err) {
                await runQuery('ROLLBACK');
                console.error('处理过期拼团失败:', err);
            }
        }
    } catch (err) {
        console.error('检查过期拼团失败:', err);
    }
}

async function checkDisabledGroupDeals() {
    try {
        const now = formatDate(new Date());
        
        const activeGroupsOfDisabledDeals = await allQuery(`
            SELECT go.*, gd.group_price, gd.required_people, gd.is_active, gd.end_time
            FROM group_orders go
            JOIN group_deals gd ON go.deal_id = gd.id
            WHERE go.status = 'pending' 
            AND (gd.is_active = 0 OR gd.end_time < ?)
        `, [now]);

        for (const group of activeGroupsOfDisabledDeals) {
            await runQuery('BEGIN TRANSACTION');
            try {
                const participants = await allQuery(`
                    SELECT gp.*, u.id as user_id, o.total_price
                    FROM group_participants gp
                    JOIN users u ON gp.user_id = u.id
                    LEFT JOIN orders o ON gp.order_id = o.id
                    WHERE gp.group_order_id = ? AND gp.status = 'paid'
                `, [group.id]);

                for (const participant of participants) {
                    if (participant.total_price > 0) {
                        await runQuery('UPDATE users SET balance = balance + ? WHERE id = ?', 
                            [participant.total_price, participant.user_id]);
                    }
                    if (participant.order_id) {
                        await runQuery('UPDATE orders SET status = ? WHERE id = ?', ['refunded', participant.order_id]);
                    }
                }

                await runQuery('UPDATE group_participants SET status = ? WHERE group_order_id = ?', ['refunded', group.id]);
                await runQuery('UPDATE group_orders SET status = ? WHERE id = ?', ['cancelled', group.id]);

                await runQuery('COMMIT');
                console.log(`拼团单 ${group.id} 因活动下架/结束，已自动退款`);
            } catch (err) {
                await runQuery('ROLLBACK');
                console.error('处理下架拼团失败:', err);
            }
        }
    } catch (err) {
        console.error('检查下架拼团失败:', err);
    }
}

setInterval(checkExpiredGroupOrders, 60000);
setInterval(checkDisabledGroupDeals, 60000);

app.get('/api/group-deals', async (req, res) => {
    try {
        const now = formatDate(new Date());
        
        const deals = await allQuery(`
            SELECT gd.*, p.name as product_name, p.image as product_image, p.stock as product_stock, p.price as original_price
            FROM group_deals gd
            JOIN products p ON gd.product_id = p.id
            WHERE gd.is_active = 1
            AND (gd.start_time IS NULL OR gd.start_time <= ?)
            AND (gd.end_time IS NULL OR gd.end_time >= ?)
            ORDER BY gd.created_at DESC
        `, [now, now]);

        const result = [];
        for (const deal of deals) {
            const successGroups = await getQuery(`
                SELECT COUNT(*) as count FROM group_orders WHERE deal_id = ? AND status = 'success'
            `, [deal.id]);

            const pendingGroups = await getQuery(`
                SELECT COUNT(*) as count FROM group_orders WHERE deal_id = ? AND status = 'pending' AND expire_time > ?
            `, [deal.id, now]);

            const usedSlots = successGroups.count + pendingGroups.count;
            const remainingSlots = deal.stock - usedSlots;
            const progress = deal.stock > 0 ? Math.min(100, Math.round((usedSlots / deal.stock) * 100)) : 0;

            result.push({
                ...deal,
                total_joined: usedSlots,
                remaining_slots: remainingSlots,
                progress: progress
            });
        }

        res.json(result);
    } catch (error) {
        console.error('Get group deals error:', error);
        res.status(500).json({ error: '获取拼团活动列表失败' });
    }
});

app.get('/api/group-deals/:id', async (req, res) => {
    try {
        const dealId = req.params.id;
        const now = formatDate(new Date());

        const deal = await getQuery(`
            SELECT gd.*, p.name as product_name, p.image as product_image, 
                   p.stock as product_stock, p.price as original_price, p.description
            FROM group_deals gd
            JOIN products p ON gd.product_id = p.id
            WHERE gd.id = ? AND gd.is_active = 1
            AND (gd.start_time IS NULL OR gd.start_time <= ?)
            AND (gd.end_time IS NULL OR gd.end_time >= ?)
        `, [dealId, now, now]);

        if (!deal) {
            return res.status(404).json({ error: '拼团活动不存在或已结束' });
        }

        const activeGroups = await allQuery(`
            SELECT go.*, u.username as initiator_name,
                   (SELECT COUNT(*) FROM group_participants gp WHERE gp.group_order_id = go.id AND gp.status = 'paid') as paid_count
            FROM group_orders go
            JOIN users u ON go.initiator_id = u.id
            WHERE go.deal_id = ? AND go.status = 'pending' AND go.expire_time > ?
            ORDER BY go.created_at DESC
        `, [dealId, now]);

        const groupsWithDetails = [];
        for (const group of activeGroups) {
            const participants = await allQuery(`
                SELECT gp.*, u.username
                FROM group_participants gp
                JOIN users u ON gp.user_id = u.id
                WHERE gp.group_order_id = ?
            `, [group.id]);

            groupsWithDetails.push({
                ...group,
                participants,
                remaining: deal.required_people - (group.paid_count || group.current_people)
            });
        }

        const successGroups = await getQuery(`
            SELECT COUNT(*) as count FROM group_orders WHERE deal_id = ? AND status = 'success'
        `, [dealId]);

        const usedSlots = successGroups.count + activeGroups.length;
        const remainingSlots = deal.stock - usedSlots;

        res.json({
            ...deal,
            active_groups: groupsWithDetails,
            total_joined: usedSlots,
            remaining_slots: remainingSlots
        });
    } catch (error) {
        console.error('Get group deal error:', error);
        res.status(500).json({ error: '获取拼团活动详情失败' });
    }
});

app.get('/api/admin/group-deals', isAdmin, async (req, res) => {
    try {
        const deals = await allQuery(`
            SELECT gd.*, p.name as product_name, p.image as product_image, p.price as original_price
            FROM group_deals gd
            JOIN products p ON gd.product_id = p.id
            ORDER BY gd.created_at DESC
        `);

        res.json(deals);
    } catch (error) {
        console.error('Get admin group deals error:', error);
        res.status(500).json({ error: '获取拼团活动列表失败' });
    }
});

app.get('/api/admin/group-deals/:id', isAdmin, async (req, res) => {
    try {
        const deal = await getQuery(`
            SELECT gd.*, p.name as product_name, p.image as product_image, p.price as original_price
            FROM group_deals gd
            JOIN products p ON gd.product_id = p.id
            WHERE gd.id = ?
        `, [req.params.id]);

        if (!deal) {
            return res.status(404).json({ error: '拼团活动不存在' });
        }

        res.json(deal);
    } catch (error) {
        console.error('Get group deal error:', error);
        res.status(500).json({ error: '获取拼团活动详情失败' });
    }
});

app.post('/api/admin/group-deals', isAdmin, async (req, res) => {
    const { product_id, group_price, required_people, duration_hours, start_time, end_time, stock } = req.body;
    
    if (!product_id || !group_price || group_price <= 0) {
        return res.status(400).json({ error: '商品ID和有效拼团价格是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        const dealStock = stock || product.stock;

        const result = await runQuery(`
            INSERT INTO group_deals (product_id, group_price, required_people, duration_hours, start_time, end_time, stock, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `, [
            product_id,
            parseFloat(group_price),
            parseInt(required_people) || 2,
            parseInt(duration_hours) || 24,
            start_time || null,
            end_time || null,
            dealStock
        ]);

        res.json({ success: true, deal_id: result.lastID });
    } catch (error) {
        console.error('Create group deal error:', error);
        res.status(500).json({ error: '创建拼团活动失败' });
    }
});

app.put('/api/admin/group-deals/:id', isAdmin, async (req, res) => {
    const dealId = req.params.id;
    const { product_id, group_price, required_people, duration_hours, start_time, end_time, stock, is_active } = req.body;

    try {
        const existingDeal = await getQuery('SELECT * FROM group_deals WHERE id = ?', [dealId]);
        if (!existingDeal) {
            return res.status(404).json({ error: '拼团活动不存在' });
        }

        if (product_id) {
            const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
            if (!product) {
                return res.status(404).json({ error: '商品不存在' });
            }
        }

        await runQuery(`
            UPDATE group_deals 
            SET product_id = ?, group_price = ?, required_people = ?, duration_hours = ?, 
                start_time = ?, end_time = ?, stock = ?, is_active = ?
            WHERE id = ?
        `, [
            product_id !== undefined ? product_id : existingDeal.product_id,
            group_price !== undefined ? parseFloat(group_price) : existingDeal.group_price,
            required_people !== undefined ? parseInt(required_people) : existingDeal.required_people,
            duration_hours !== undefined ? parseInt(duration_hours) : existingDeal.duration_hours,
            start_time !== undefined ? start_time : existingDeal.start_time,
            end_time !== undefined ? end_time : existingDeal.end_time,
            stock !== undefined ? stock : existingDeal.stock,
            is_active !== undefined ? (is_active ? 1 : 0) : existingDeal.is_active,
            dealId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update group deal error:', error);
        res.status(500).json({ error: '更新拼团活动失败' });
    }
});

app.delete('/api/admin/group-deals/:id', isAdmin, async (req, res) => {
    const dealId = req.params.id;
    
    try {
        const pendingGroups = await getQuery(`
            SELECT COUNT(*) as count FROM group_orders WHERE deal_id = ? AND status = 'pending'
        `, [dealId]);

        if (pendingGroups.count > 0) {
            return res.status(400).json({ error: '该活动有进行中的拼团单，无法删除' });
        }

        const result = await runQuery('DELETE FROM group_deals WHERE id = ?', [dealId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '拼团活动不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Delete group deal error:', error);
        res.status(500).json({ error: '删除拼团活动失败' });
    }
});

app.post('/api/group-orders/create', isAuthenticated, async (req, res) => {
    const { deal_id } = req.body;
    
    if (!deal_id) {
        return res.status(400).json({ error: '拼团活动ID是必填项' });
    }

    try {
        const now = formatDate(new Date());
        const deal = await getQuery(`
            SELECT gd.*, p.stock as product_stock, p.price as original_price
            FROM group_deals gd
            JOIN products p ON gd.product_id = p.id
            WHERE gd.id = ? AND gd.is_active = 1
            AND (gd.start_time IS NULL OR gd.start_time <= ?)
            AND (gd.end_time IS NULL OR gd.end_time >= ?)
        `, [deal_id, now, now]);

        if (!deal) {
            return res.status(404).json({ error: '拼团活动不存在或已结束' });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < deal.group_price) {
            return res.status(400).json({ 
                error: '余额不足',
                required: deal.group_price,
                current: user.balance
            });
        }

        const successGroups = await getQuery(`
            SELECT COUNT(*) as count FROM group_orders WHERE deal_id = ? AND status = 'success'
        `, [deal_id]);

        const pendingGroups = await getQuery(`
            SELECT COUNT(*) as count FROM group_orders WHERE deal_id = ? AND status = 'pending' AND expire_time > ?
        `, [deal_id, now]);

        const usedSlots = successGroups.count + pendingGroups.count;
        if (usedSlots >= deal.stock) {
            return res.status(400).json({ error: '该拼团活动名额已满' });
        }

        if (deal.product_stock < 1) {
            return res.status(400).json({ error: '商品库存不足' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            const expireTime = addHours(new Date(), deal.duration_hours);
            
            const groupResult = await runQuery(`
                INSERT INTO group_orders (deal_id, initiator_id, current_people, status, expire_time)
                VALUES (?, ?, 1, 'pending', ?)
            `, [deal_id, req.session.userId, formatDate(expireTime)]);

            const groupOrderId = groupResult.lastID;

            const orderResult = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                VALUES (?, ?, 1, ?, 'paid')
            `, [req.session.userId, deal.product_id, deal.group_price]);

            const orderId = orderResult.lastID;

            await runQuery(`
                INSERT INTO group_participants (group_order_id, user_id, order_id, status)
                VALUES (?, ?, ?, 'paid')
            `, [groupOrderId, req.session.userId, orderId]);

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [deal.group_price, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - 1 WHERE id = ?', [deal.product_id]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);

            res.json({ 
                success: true, 
                group_order_id: groupOrderId,
                order_id: orderId,
                new_balance: updatedUser.balance
            });
        } catch (err) {
            await runQuery('ROLLBACK');
            throw err;
        }
    } catch (error) {
        console.error('Create group order error:', error);
        res.status(500).json({ error: error.message || '发起拼团失败' });
    }
});

app.post('/api/group-orders/:id/join', isAuthenticated, async (req, res) => {
    const groupOrderId = req.params.id;
    
    try {
        const now = formatDate(new Date());
        const groupOrder = await getQuery(`
            SELECT go.*, gd.group_price, gd.required_people, gd.product_id, gd.stock as deal_stock,
                   p.stock as product_stock
            FROM group_orders go
            JOIN group_deals gd ON go.deal_id = gd.id
            JOIN products p ON gd.product_id = p.id
            WHERE go.id = ? AND go.status = 'pending'
        `, [groupOrderId]);

        if (!groupOrder) {
            return res.status(404).json({ error: '拼团单不存在或已结束' });
        }

        if (groupOrder.expire_time <= now) {
            return res.status(400).json({ error: '该拼团单已过期' });
        }

        const existingParticipant = await getQuery(`
            SELECT * FROM group_participants WHERE group_order_id = ? AND user_id = ?
        `, [groupOrderId, req.session.userId]);

        if (existingParticipant) {
            return res.status(400).json({ error: '您已参与该拼团单' });
        }

        const paidCount = await getQuery(`
            SELECT COUNT(*) as count FROM group_participants WHERE group_order_id = ? AND status = 'paid'
        `, [groupOrderId]);

        if (paidCount.count >= groupOrder.required_people) {
            return res.status(400).json({ error: '该拼团单已满' });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < groupOrder.group_price) {
            return res.status(400).json({ 
                error: '余额不足',
                required: groupOrder.group_price,
                current: user.balance
            });
        }

        if (groupOrder.product_stock < 1) {
            return res.status(400).json({ error: '商品库存不足' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            const orderResult = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                VALUES (?, ?, 1, ?, 'paid')
            `, [req.session.userId, groupOrder.product_id, groupOrder.group_price]);

            const orderId = orderResult.lastID;

            await runQuery(`
                INSERT INTO group_participants (group_order_id, user_id, order_id, status)
                VALUES (?, ?, ?, 'paid')
            `, [groupOrderId, req.session.userId, orderId]);

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [groupOrder.group_price, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - 1 WHERE id = ?', [groupOrder.product_id]);

            const newPaidCount = paidCount.count + 1;
            await runQuery('UPDATE group_orders SET current_people = ? WHERE id = ?', [newPaidCount, groupOrderId]);

            if (newPaidCount >= groupOrder.required_people) {
                await runQuery('UPDATE group_orders SET status = ? WHERE id = ?', ['success', groupOrderId]);
            }

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            const isSuccess = newPaidCount >= groupOrder.required_people;

            res.json({ 
                success: true, 
                group_order_id: groupOrderId,
                order_id: orderId,
                new_balance: updatedUser.balance,
                group_success: isSuccess,
                current_people: newPaidCount
            });
        } catch (err) {
            await runQuery('ROLLBACK');
            throw err;
        }
    } catch (error) {
        console.error('Join group order error:', error);
        res.status(500).json({ error: error.message || '参与拼团失败' });
    }
});

app.get('/api/my-group-orders', isAuthenticated, async (req, res) => {
    try {
        const groupOrders = await allQuery(`
            SELECT go.*, gd.group_price, gd.required_people, gd.product_id,
                   p.name as product_name, p.image as product_image
            FROM group_orders go
            JOIN group_deals gd ON go.deal_id = gd.id
            JOIN products p ON gd.product_id = p.id
            WHERE go.initiator_id = ? OR EXISTS (
                SELECT 1 FROM group_participants gp 
                WHERE gp.group_order_id = go.id AND gp.user_id = ?
            )
            ORDER BY go.created_at DESC
        `, [req.session.userId, req.session.userId]);

        const result = [];
        for (const group of groupOrders) {
            const participants = await allQuery(`
                SELECT gp.*, u.username
                FROM group_participants gp
                JOIN users u ON gp.user_id = u.id
                WHERE gp.group_order_id = ?
            `, [group.id]);

            const paidCount = participants.filter(p => p.status === 'paid').length;

            result.push({
                ...group,
                participants,
                paid_count: paidCount,
                remaining: group.required_people - paidCount
            });
        }

        res.json(result);
    } catch (error) {
        console.error('Get my group orders error:', error);
        res.status(500).json({ error: '获取我的拼团单失败' });
    }
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
