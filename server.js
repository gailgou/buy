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

        const vipInfo = await getUserBestVipDiscount(req.session.userId);
        const originalPrice = product.price * quantity;
        const discountRate = vipInfo.discount_rate || 1.0;
        const totalPrice = originalPrice * discountRate;

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, quantity, total_price, status)
            VALUES (?, ?, ?, ?, 'unpaid')
        `, [req.session.userId, product_id, quantity, totalPrice]);

        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [result.lastID]);

        res.json({ 
            success: true, 
            order: order,
            vip_discount: {
                has_vip: vipInfo.hasVip,
                original_price: originalPrice,
                discount_rate: discountRate,
                discounted_price: totalPrice
            }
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

        const vipInfo = await getUserBestVipDiscount(req.session.userId);
        const originalPrice = product.price * quantity;
        const discountRate = vipInfo.discount_rate || 1.0;
        const totalPrice = originalPrice * discountRate;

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
                new_balance: updatedUser.balance,
                vip_discount: {
                    has_vip: vipInfo.hasVip,
                    original_price: originalPrice,
                    discount_rate: discountRate,
                    discounted_price: totalPrice
                }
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

async function getUserBestVipDiscount(userId) {
    const now = new Date().toISOString();
    const activeCards = await allQuery(`
        SELECT uv.*, 
               vc.id as vip_card_id, 
               vc.display_name, 
               vc.monthly_price, 
               vc.yearly_price, 
               vc.discount_rate,
               vc.description
        FROM user_vip_cards uv
        JOIN vip_cards vc ON uv.vip_card_id = vc.id
        WHERE uv.user_id = ? 
        AND uv.is_active = 1 
        AND uv.end_time > ?
        ORDER BY vc.discount_rate ASC, uv.end_time DESC
    `, [userId, now]);

    if (activeCards.length === 0) {
        return { hasVip: false, discount_rate: 1.0, bestCard: null, allCards: [] };
    }

    const bestDiscount = activeCards[0].discount_rate;
    const sameDiscountCards = activeCards.filter(c => c.discount_rate === bestDiscount);
    
    let maxEndTime = sameDiscountCards[0].end_time;
    let latestCard = sameDiscountCards[0];
    
    for (const card of sameDiscountCards) {
        if (new Date(card.end_time) > new Date(maxEndTime)) {
            maxEndTime = card.end_time;
            latestCard = card;
        }
    }
    
    const bestCard = latestCard;
    
    return { 
        hasVip: true, 
        discount_rate: bestCard.discount_rate,
        bestCard: {
            user_vip_id: bestCard.id,
            vip_card_id: bestCard.vip_card_id,
            level: bestCard.level,
            display_name: bestCard.display_name,
            start_time: bestCard.start_time,
            end_time: maxEndTime,
            discount_rate: bestCard.discount_rate,
            monthly_price: bestCard.monthly_price,
            yearly_price: bestCard.yearly_price,
            description: bestCard.description
        },
        allCards: activeCards.map(c => ({
            user_vip_id: c.id,
            vip_card_id: c.vip_card_id,
            level: c.level,
            start_time: c.start_time,
            end_time: c.end_time,
            discount_rate: c.discount_rate
        }))
    };
}

app.get('/api/vip/cards', async (req, res) => {
    try {
        const cards = await allQuery(`
            SELECT * FROM vip_cards 
            WHERE is_active = 1 
            ORDER BY discount_rate ASC
        `);

        let userVipInfo = null;
        if (req.session && req.session.userId) {
            userVipInfo = await getUserBestVipDiscount(req.session.userId);
        }

        res.json({
            cards,
            userVip: userVipInfo
        });
    } catch (error) {
        console.error('Get VIP cards error:', error);
        res.status(500).json({ error: '获取VIP卡列表失败' });
    }
});

app.get('/api/vip/my-status', isAuthenticated, async (req, res) => {
    try {
        const vipInfo = await getUserBestVipDiscount(req.session.userId);
        
        const history = await allQuery(`
            SELECT uv.*, vc.display_name, vc.monthly_price, vc.yearly_price
            FROM user_vip_cards uv
            JOIN vip_cards vc ON uv.vip_card_id = vc.id
            WHERE uv.user_id = ?
            ORDER BY uv.created_at DESC
        `, [req.session.userId]);

        res.json({
            ...vipInfo,
            history
        });
    } catch (error) {
        console.error('Get VIP status error:', error);
        res.status(500).json({ error: '获取VIP状态失败' });
    }
});

function addMonths(date, months) {
    const result = new Date(date);
    result.setMonth(result.getMonth() + months);
    return result;
}

function addYears(date, years) {
    const result = new Date(date);
    result.setFullYear(result.getFullYear() + years);
    return result;
}

app.post('/api/vip/purchase', isAuthenticated, async (req, res) => {
    const { vip_card_id, purchase_type } = req.body;

    if (!vip_card_id || !purchase_type) {
        return res.status(400).json({ error: '请选择VIP卡和购买类型' });
    }

    if (!['month', 'year'].includes(purchase_type)) {
        return res.status(400).json({ error: '购买类型无效' });
    }

    try {
        const vipCard = await getQuery('SELECT * FROM vip_cards WHERE id = ? AND is_active = 1', [vip_card_id]);
        if (!vipCard) {
            return res.status(404).json({ error: 'VIP卡不存在或已下架' });
        }

        let originalPrice, paidPrice;
        const durationMonths = purchase_type === 'year' ? 12 : 1;

        if (purchase_type === 'year') {
            originalPrice = vipCard.monthly_price * 12;
            paidPrice = vipCard.yearly_price;
        } else {
            originalPrice = vipCard.monthly_price;
            paidPrice = vipCard.monthly_price;
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < paidPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: paidPrice,
                current: user.balance
            });
        }

        const now = new Date();
        const existingSameLevelCard = await getQuery(`
            SELECT * FROM user_vip_cards 
            WHERE user_id = ? AND level = ? AND is_active = 1 AND end_time > ?
            ORDER BY end_time DESC
            LIMIT 1
        `, [req.session.userId, vipCard.level, now.toISOString()]);

        let startTime, endTime;
        
        if (existingSameLevelCard) {
            startTime = new Date(existingSameLevelCard.end_time);
            if (purchase_type === 'year') {
                endTime = addYears(startTime, 1);
            } else {
                endTime = addMonths(startTime, 1);
            }
        } else {
            startTime = now;
            if (purchase_type === 'year') {
                endTime = addYears(now, 1);
            } else {
                endTime = addMonths(now, 1);
            }
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [paidPrice, req.session.userId]);

            await runQuery(`
                INSERT INTO user_vip_cards 
                (user_id, vip_card_id, level, start_time, end_time, purchase_type, original_price, paid_price, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
            `, [
                req.session.userId, 
                vipCard.id, 
                vipCard.level,
                startTime.toISOString(),
                endTime.toISOString(),
                purchase_type,
                originalPrice,
                paidPrice
            ]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            const updatedVipInfo = await getUserBestVipDiscount(req.session.userId);

            res.json({
                success: true,
                message: existingSameLevelCard ? '续费成功' : '购买成功',
                new_balance: updatedUser.balance,
                vipInfo: updatedVipInfo,
                purchasedCard: {
                    level: vipCard.level,
                    display_name: vipCard.display_name,
                    duration_months: durationMonths,
                    original_price: originalPrice,
                    paid_price: paidPrice,
                    start_time: startTime.toISOString(),
                    end_time: endTime.toISOString()
                }
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Purchase VIP card error:', error);
        res.status(500).json({ error: error.message || '购买VIP卡失败' });
    }
});

app.get('/api/admin/vip/cards', isAdmin, async (req, res) => {
    try {
        const cards = await allQuery('SELECT * FROM vip_cards ORDER BY discount_rate ASC');
        
        const stats = {};
        const now = new Date().toISOString();
        
        for (const card of cards) {
            const activeCount = await getQuery(`
                SELECT COUNT(*) as count FROM user_vip_cards 
                WHERE vip_card_id = ? AND is_active = 1 AND end_time > ?
            `, [card.id, now]);
            stats[card.id] = activeCount.count;
        }

        res.json({
            cards,
            activeStats: stats
        });
    } catch (error) {
        console.error('Get admin VIP cards error:', error);
        res.status(500).json({ error: '获取VIP卡管理列表失败' });
    }
});

app.get('/api/admin/vip/cards/:id', isAdmin, async (req, res) => {
    try {
        const card = await getQuery('SELECT * FROM vip_cards WHERE id = ?', [req.params.id]);
        if (!card) {
            return res.status(404).json({ error: 'VIP卡不存在' });
        }
        res.json(card);
    } catch (error) {
        console.error('Get VIP card detail error:', error);
        res.status(500).json({ error: '获取VIP卡详情失败' });
    }
});

app.post('/api/admin/vip/cards', isAdmin, async (req, res) => {
    const { level, display_name, description, monthly_price, yearly_price, discount_rate, yearly_discount_rate } = req.body;

    if (!level || !display_name || monthly_price === undefined || discount_rate === undefined) {
        return res.status(400).json({ error: '缺少必要参数' });
    }

    try {
        const existing = await getQuery('SELECT * FROM vip_cards WHERE level = ?', [level]);
        if (existing) {
            return res.status(400).json({ error: '该等级VIP卡已存在' });
        }

        const calcYearlyPrice = yearly_price !== undefined ? yearly_price : (monthly_price * 12 * (yearly_discount_rate || 0.9));

        const result = await runQuery(`
            INSERT INTO vip_cards 
            (level, display_name, description, monthly_price, yearly_price, discount_rate, yearly_discount_rate, is_active)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `, [
            level,
            display_name,
            description || '',
            parseFloat(monthly_price),
            parseFloat(calcYearlyPrice),
            parseFloat(discount_rate),
            parseFloat(yearly_discount_rate || 0.9)
        ]);

        res.json({ success: true, vip_card_id: result.lastID });
    } catch (error) {
        console.error('Add VIP card error:', error);
        res.status(500).json({ error: '添加VIP卡失败' });
    }
});

app.put('/api/admin/vip/cards/:id', isAdmin, async (req, res) => {
    const { display_name, description, monthly_price, yearly_price, discount_rate, yearly_discount_rate, is_active } = req.body;
    const cardId = req.params.id;

    try {
        const existingCard = await getQuery('SELECT * FROM vip_cards WHERE id = ?', [cardId]);
        if (!existingCard) {
            return res.status(404).json({ error: 'VIP卡不存在' });
        }

        const updateFields = [];
        const updateValues = [];

        if (display_name !== undefined) {
            updateFields.push('display_name = ?');
            updateValues.push(display_name);
        }
        if (description !== undefined) {
            updateFields.push('description = ?');
            updateValues.push(description);
        }
        if (monthly_price !== undefined) {
            updateFields.push('monthly_price = ?');
            updateValues.push(parseFloat(monthly_price));
        }
        if (yearly_price !== undefined) {
            updateFields.push('yearly_price = ?');
            updateValues.push(parseFloat(yearly_price));
        }
        if (discount_rate !== undefined) {
            updateFields.push('discount_rate = ?');
            updateValues.push(parseFloat(discount_rate));
        }
        if (yearly_discount_rate !== undefined) {
            updateFields.push('yearly_discount_rate = ?');
            updateValues.push(parseFloat(yearly_discount_rate));
        }
        if (is_active !== undefined) {
            updateFields.push('is_active = ?');
            updateValues.push(is_active ? 1 : 0);
        }
        
        updateFields.push('updated_at = CURRENT_TIMESTAMP');
        updateValues.push(cardId);

        await runQuery(`
            UPDATE vip_cards 
            SET ${updateFields.join(', ')}
            WHERE id = ?
        `, updateValues);

        res.json({ success: true });
    } catch (error) {
        console.error('Update VIP card error:', error);
        res.status(500).json({ error: '更新VIP卡失败' });
    }
});

app.put('/api/admin/vip/cards/:id/toggle', isAdmin, async (req, res) => {
    const cardId = req.params.id;

    try {
        const card = await getQuery('SELECT * FROM vip_cards WHERE id = ?', [cardId]);
        if (!card) {
            return res.status(404).json({ error: 'VIP卡不存在' });
        }

        const newStatus = card.is_active ? 0 : 1;
        await runQuery('UPDATE vip_cards SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newStatus, cardId]);

        res.json({ 
            success: true, 
            is_active: newStatus === 1,
            message: newStatus === 1 ? '已启用' : '已禁用'
        });
    } catch (error) {
        console.error('Toggle VIP card error:', error);
        res.status(500).json({ error: '操作失败' });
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

        const vipInfo = await getUserBestVipDiscount(req.session.userId);
        const discountRate = vipInfo.discount_rate || 1.0;

        let originalTotalPrice = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemOriginal = item.price * item.quantity;
            originalTotalPrice += itemOriginal;
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                quantity: item.quantity,
                original_total: itemOriginal,
                discounted_total: itemOriginal * discountRate
            });
        }

        const totalPrice = originalTotalPrice * discountRate;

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
                const itemTotal = (item.price * item.quantity) * discountRate;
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
                original_total_price: originalTotalPrice,
                total_price: totalPrice,
                new_balance: updatedUser.balance,
                details: orderDetails,
                vip_discount: {
                    has_vip: vipInfo.hasVip,
                    original_price: originalTotalPrice,
                    discount_rate: discountRate,
                    discounted_price: totalPrice,
                    saved: originalTotalPrice - totalPrice
                }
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
