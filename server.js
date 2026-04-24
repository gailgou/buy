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

async function getUserLevel(growthValue) {
    const level = await getQuery(`
        SELECT * FROM user_levels 
        WHERE min_growth <= ? 
        AND (max_growth IS NULL OR max_growth >= ?)
        ORDER BY sort_order DESC
        LIMIT 1
    `, [growthValue, growthValue]);
    return level;
}

async function getAvailableLevelsForUser(userId, growthValue) {
    const claimedLevels = await allQuery(`
        SELECT level_id FROM user_level_rewards WHERE user_id = ?
    `, [userId]);
    const claimedLevelIds = claimedLevels.map(l => l.level_id);

    const availableLevels = await allQuery(`
        SELECT * FROM user_levels 
        WHERE min_growth <= ? 
        ORDER BY sort_order ASC
    `, [growthValue]);

    return availableLevels.map(level => ({
        ...level,
        is_claimed: claimedLevelIds.includes(level.id)
    }));
}

app.get('/api/user', isAuthenticated, async (req, res) => {
    try {
        const user = await getQuery('SELECT id, username, balance, is_admin, growth_value FROM users WHERE id = ?', [req.session.userId]);
        if (user) {
            const level = await getUserLevel(user.growth_value);
            const availableLevels = await getAvailableLevelsForUser(user.id, user.growth_value);
            const nextLevel = await getQuery(`
                SELECT * FROM user_levels 
                WHERE min_growth > ? 
                ORDER BY sort_order ASC
                LIMIT 1
            `, [user.growth_value]);

            res.json({
                id: user.id,
                username: user.username,
                balance: user.balance,
                is_admin: user.is_admin === 1,
                growth_value: user.growth_value,
                current_level: level,
                next_level: nextLevel,
                available_levels: availableLevels
            });
        } else {
            res.status(404).json({ error: '用户不存在' });
        }
    } catch (error) {
        console.error('Get user error:', error);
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
    const { coupon_id } = req.body;
    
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

        let coupon = null;
        let couponDiscount = 0;
        
        if (coupon_id) {
            coupon = await getQuery(`
                SELECT * FROM coupons 
                WHERE id = ? AND user_id = ? AND is_used = 0
            `, [coupon_id, req.session.userId]);
            
            if (!coupon) {
                return res.status(400).json({ error: '优惠券不存在或已被使用' });
            }
            couponDiscount = coupon.amount;
        }

        const actualPayAmount = Math.max(0, order.total_price - couponDiscount);

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < actualPayAmount) {
            return res.status(400).json({ 
                error: '余额不足',
                required: actualPayAmount,
                current: user.balance,
                coupon_discount: couponDiscount
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            if (actualPayAmount > 0) {
                await runQuery('UPDATE users SET balance = balance - ?, growth_value = growth_value + ? WHERE id = ?', [actualPayAmount, order.total_price, req.session.userId]);
            } else {
                await runQuery('UPDATE users SET growth_value = growth_value + ? WHERE id = ?', [order.total_price, req.session.userId]);
            }
            
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            
            if (coupon) {
                await runQuery(`
                    UPDATE orders SET status = ?, coupon_id = ? WHERE id = ?
                `, ['paid', coupon_id, orderId]);
                
                await runQuery(`
                    UPDATE coupons SET is_used = 1, used_at = CURRENT_TIMESTAMP, order_id = ? WHERE id = ?
                `, [orderId, coupon_id]);
            } else {
                await runQuery('UPDATE orders SET status = ? WHERE id = ?', ['paid', orderId]);
            }

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance, growth_value FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                growth_value: updatedUser.growth_value,
                coupon_used: coupon ? true : false,
                coupon_discount: couponDiscount,
                actual_pay: actualPayAmount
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

        const totalPrice = product.price * quantity;
        
        let coupon = null;
        let couponDiscount = 0;
        
        if (coupon_id) {
            coupon = await getQuery(`
                SELECT * FROM coupons 
                WHERE id = ? AND user_id = ? AND is_used = 0
            `, [coupon_id, req.session.userId]);
            
            if (!coupon) {
                return res.status(400).json({ error: '优惠券不存在或已被使用' });
            }
            couponDiscount = coupon.amount;
        }

        const actualPayAmount = Math.max(0, totalPrice - couponDiscount);
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < actualPayAmount) {
            return res.status(400).json({ 
                error: '余额不足',
                required: actualPayAmount,
                current: user.balance,
                coupon_discount: couponDiscount
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            if (actualPayAmount > 0) {
                await runQuery('UPDATE users SET balance = balance - ?, growth_value = growth_value + ? WHERE id = ?', [actualPayAmount, totalPrice, req.session.userId]);
            } else {
                await runQuery('UPDATE users SET growth_value = growth_value + ? WHERE id = ?', [totalPrice, req.session.userId]);
            }
            
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [quantity, product_id]);
            
            let orderId;
            if (coupon) {
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, status, coupon_id)
                    VALUES (?, ?, ?, ?, 'paid', ?)
                `, [req.session.userId, product_id, quantity, totalPrice, coupon_id]);
                orderId = result.lastID;
                
                await runQuery(`
                    UPDATE coupons SET is_used = 1, used_at = CURRENT_TIMESTAMP, order_id = ? WHERE id = ?
                `, [orderId, coupon_id]);
            } else {
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                    VALUES (?, ?, ?, ?, 'paid')
                `, [req.session.userId, product_id, quantity, totalPrice]);
                orderId = result.lastID;
            }

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance, growth_value FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                growth_value: updatedUser.growth_value,
                coupon_used: coupon ? true : false,
                coupon_discount: couponDiscount,
                actual_pay: actualPayAmount
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Purchase error:', error);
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

        let coupon = null;
        let couponDiscount = 0;
        
        if (coupon_id) {
            coupon = await getQuery(`
                SELECT * FROM coupons 
                WHERE id = ? AND user_id = ? AND is_used = 0
            `, [coupon_id, req.session.userId]);
            
            if (!coupon) {
                return res.status(400).json({ error: '优惠券不存在或已被使用' });
            }
            couponDiscount = coupon.amount;
        }

        const actualPayAmount = Math.max(0, totalPrice - couponDiscount);
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < actualPayAmount) {
            return res.status(400).json({ 
                error: '余额不足',
                required: actualPayAmount,
                current: user.balance,
                coupon_discount: couponDiscount
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const orderIds = [];
            let firstOrderId = null;
            
            for (let i = 0; i < cartItems.length; i++) {
                const item = cartItems[i];
                const itemTotal = item.price * item.quantity;
                
                let result;
                if (coupon && i === 0) {
                    result = await runQuery(`
                        INSERT INTO orders (user_id, product_id, quantity, total_price, status, coupon_id)
                        VALUES (?, ?, ?, ?, 'paid', ?)
                    `, [req.session.userId, item.product_id, item.quantity, itemTotal, coupon_id]);
                } else {
                    result = await runQuery(`
                        INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                        VALUES (?, ?, ?, ?, 'paid')
                    `, [req.session.userId, item.product_id, item.quantity, itemTotal]);
                }
                
                orderIds.push(result.lastID);
                if (i === 0) {
                    firstOrderId = result.lastID;
                }

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
            }

            if (actualPayAmount > 0) {
                await runQuery('UPDATE users SET balance = balance - ?, growth_value = growth_value + ? WHERE id = ?', [actualPayAmount, totalPrice, req.session.userId]);
            } else {
                await runQuery('UPDATE users SET growth_value = growth_value + ? WHERE id = ?', [totalPrice, req.session.userId]);
            }

            if (coupon && firstOrderId) {
                await runQuery(`
                    UPDATE coupons SET is_used = 1, used_at = CURRENT_TIMESTAMP, order_id = ? WHERE id = ?
                `, [firstOrderId, coupon_id]);
            }

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, req.session.userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance, growth_value FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                total_price: totalPrice,
                new_balance: updatedUser.balance,
                growth_value: updatedUser.growth_value,
                coupon_used: coupon ? true : false,
                coupon_discount: couponDiscount,
                actual_pay: actualPayAmount,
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

app.get('/api/admin/levels', isAdmin, async (req, res) => {
    try {
        const levels = await allQuery('SELECT * FROM user_levels ORDER BY sort_order ASC');
        res.json(levels);
    } catch (error) {
        console.error('Get levels error:', error);
        res.status(500).json({ error: '获取等级列表失败' });
    }
});

app.get('/api/admin/levels/:id', isAdmin, async (req, res) => {
    try {
        const level = await getQuery('SELECT * FROM user_levels WHERE id = ?', [req.params.id]);
        if (level) {
            res.json(level);
        } else {
            res.status(404).json({ error: '等级不存在' });
        }
    } catch (error) {
        console.error('Get level error:', error);
        res.status(500).json({ error: '获取等级信息失败' });
    }
});

app.post('/api/admin/levels', isAdmin, async (req, res) => {
    const { level_name, min_growth, max_growth, coupon_amount, sort_order } = req.body;
    
    if (!level_name || min_growth === undefined || coupon_amount === undefined) {
        return res.status(400).json({ error: '等级名称、最低成长值和优惠券金额是必填项' });
    }

    if (parseFloat(min_growth) < 0 || parseFloat(coupon_amount) < 0) {
        return res.status(400).json({ error: '成长值和优惠券金额不能为负数' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO user_levels (level_name, min_growth, max_growth, coupon_amount, sort_order)
            VALUES (?, ?, ?, ?, ?)
        `, [
            level_name, 
            parseFloat(min_growth), 
            max_growth !== '' && max_growth !== null ? parseFloat(max_growth) : null,
            parseFloat(coupon_amount),
            parseInt(sort_order) || 0
        ]);

        res.json({ success: true, level_id: result.lastID });
    } catch (error) {
        console.error('Create level error:', error);
        res.status(500).json({ error: '创建等级失败' });
    }
});

app.put('/api/admin/levels/:id', isAdmin, async (req, res) => {
    const levelId = req.params.id;
    const { level_name, min_growth, max_growth, coupon_amount, sort_order } = req.body;
    
    try {
        const existingLevel = await getQuery('SELECT * FROM user_levels WHERE id = ?', [levelId]);
        if (!existingLevel) {
            return res.status(404).json({ error: '等级不存在' });
        }

        await runQuery(`
            UPDATE user_levels 
            SET level_name = ?, min_growth = ?, max_growth = ?, coupon_amount = ?, sort_order = ?
            WHERE id = ?
        `, [
            level_name || existingLevel.level_name,
            min_growth !== undefined ? parseFloat(min_growth) : existingLevel.min_growth,
            max_growth !== undefined && max_growth !== '' ? parseFloat(max_growth) : null,
            coupon_amount !== undefined ? parseFloat(coupon_amount) : existingLevel.coupon_amount,
            sort_order !== undefined ? parseInt(sort_order) : existingLevel.sort_order,
            levelId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update level error:', error);
        res.status(500).json({ error: '更新等级失败' });
    }
});

app.delete('/api/admin/levels/:id', isAdmin, async (req, res) => {
    const levelId = req.params.id;
    
    try {
        const level = await getQuery('SELECT * FROM user_levels WHERE id = ?', [levelId]);
        if (!level) {
            return res.status(404).json({ error: '等级不存在' });
        }

        const couponsCount = await getQuery('SELECT COUNT(*) as count FROM coupons WHERE level_id = ?', [levelId]);
        if (couponsCount.count > 0) {
            return res.status(400).json({ error: '该等级已有用户领取优惠券，无法删除' });
        }

        const rewardsCount = await getQuery('SELECT COUNT(*) as count FROM user_level_rewards WHERE level_id = ?', [levelId]);
        if (rewardsCount.count > 0) {
            return res.status(400).json({ error: '该等级已有用户领取奖励，无法删除' });
        }

        await runQuery('DELETE FROM user_levels WHERE id = ?', [levelId]);
        res.json({ success: true });
    } catch (error) {
        console.error('Delete level error:', error);
        res.status(500).json({ error: '删除等级失败' });
    }
});

app.get('/api/user/coupons', isAuthenticated, async (req, res) => {
    try {
        const coupons = await allQuery(`
            SELECT c.*, ul.level_name
            FROM coupons c
            LEFT JOIN user_levels ul ON c.level_id = ul.id
            WHERE c.user_id = ?
            ORDER BY c.created_at DESC
        `, [req.session.userId]);
        res.json(coupons);
    } catch (error) {
        console.error('Get coupons error:', error);
        res.status(500).json({ error: '获取优惠券列表失败' });
    }
});

app.post('/api/user/claim-level-coupon/:levelId', isAuthenticated, async (req, res) => {
    const levelId = req.params.levelId;
    const userId = req.session.userId;
    
    try {
        const level = await getQuery('SELECT * FROM user_levels WHERE id = ?', [levelId]);
        if (!level) {
            return res.status(404).json({ error: '等级不存在' });
        }

        const user = await getQuery('SELECT growth_value FROM users WHERE id = ?', [userId]);
        if (!user) {
            return res.status(404).json({ error: '用户不存在' });
        }

        if (user.growth_value < level.min_growth) {
            return res.status(400).json({ error: '成长值不足，无法领取该等级优惠券' });
        }

        const existingReward = await getQuery('SELECT * FROM user_level_rewards WHERE user_id = ? AND level_id = ?', [userId, levelId]);
        if (existingReward) {
            return res.status(400).json({ error: '您已经领取过该等级的优惠券' });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery(`
                INSERT INTO user_level_rewards (user_id, level_id, claimed_at)
                VALUES (?, ?, CURRENT_TIMESTAMP)
            `, [userId, levelId]);

            const couponResult = await runQuery(`
                INSERT INTO coupons (user_id, level_id, amount, is_used, created_at)
                VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)
            `, [userId, levelId, level.coupon_amount]);

            await runQuery('COMMIT');

            res.json({ 
                success: true, 
                coupon_id: couponResult.lastID,
                amount: level.coupon_amount,
                level_name: level.level_name
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Claim coupon error:', error);
        res.status(500).json({ error: '领取优惠券失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
