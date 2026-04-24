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
    const { 
        name, image_url, stock, price, description,
        is_pre_sale, deposit_amount, balance_payment_days,
        shipping_date, deposit_refundable,
        max_sale_quantity, balance_start_date,
        balance_period_unit, balance_period_value
    } = req.body;
    
    if (!name || !price || price <= 0) {
        return res.status(400).json({ error: '商品名称和有效价格是必填项' });
    }

    if (is_pre_sale == 1) {
        const depositAmt = parseFloat(deposit_amount) || 0;
        if (depositAmt <= 0 || depositAmt >= parseFloat(price)) {
            return res.status(400).json({ error: '预售商品定金金额必须大于0且小于商品价格' });
        }
        
        const periodUnit = balance_period_unit || 'days';
        const periodValue = parseInt(balance_period_value) || 7;
        
        if (periodUnit === 'days') {
            if (periodValue < 1 || periodValue > 30) {
                return res.status(400).json({ error: '尾款支付周期（天）需在1-30天之间' });
            }
        } else if (periodUnit === 'minutes') {
            if (periodValue < 1 || periodValue > 43200) {
                return res.status(400).json({ error: '尾款支付周期（分钟）需在1-43200分钟之间（最多30天）' });
            }
        }
    }

    try {
        let imagePath = image_url || '';
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        const result = await runQuery(`
            INSERT INTO products (name, image, stock, price, description, is_pre_sale, 
                deposit_amount, balance_payment_days, shipping_date, deposit_refundable,
                max_sale_quantity, balance_start_date, balance_period_unit, balance_period_value)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            name, imagePath, parseInt(stock) || 0, parseFloat(price), description || '',
            is_pre_sale ? 1 : 0,
            parseFloat(deposit_amount) || 0,
            parseInt(balance_payment_days) || 7,
            shipping_date || '',
            deposit_refundable ? 1 : 0,
            parseInt(max_sale_quantity) || 0,
            balance_start_date || '',
            balance_period_unit || 'days',
            parseInt(balance_period_value) || 7
        ]);

        res.json({ success: true, product_id: result.lastID });
    } catch (error) {
        console.error('Add product error:', error);
        res.status(500).json({ error: '添加商品失败' });
    }
});

app.put('/api/products/:id', isAdmin, upload.single('image'), async (req, res) => {
    const { 
        name, image_url, stock, price, description,
        is_pre_sale, deposit_amount, balance_payment_days,
        shipping_date, deposit_refundable,
        max_sale_quantity, balance_start_date,
        balance_period_unit, balance_period_value
    } = req.body;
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
            SET name = ?, image = ?, stock = ?, price = ?, description = ?,
                is_pre_sale = ?, deposit_amount = ?, balance_payment_days = ?,
                shipping_date = ?, deposit_refundable = ?,
                max_sale_quantity = ?, balance_start_date = ?,
                balance_period_unit = ?, balance_period_value = ?
            WHERE id = ?
        `, [
            name !== undefined ? name : existingProduct.name,
            imagePath,
            stock !== undefined ? parseInt(stock) : existingProduct.stock,
            price !== undefined ? parseFloat(price) : existingProduct.price,
            description !== undefined ? description : existingProduct.description,
            is_pre_sale !== undefined ? (is_pre_sale ? 1 : 0) : existingProduct.is_pre_sale,
            deposit_amount !== undefined ? parseFloat(deposit_amount) : existingProduct.deposit_amount,
            balance_payment_days !== undefined ? parseInt(balance_payment_days) : existingProduct.balance_payment_days,
            shipping_date !== undefined ? shipping_date : existingProduct.shipping_date,
            deposit_refundable !== undefined ? (deposit_refundable ? 1 : 0) : existingProduct.deposit_refundable,
            max_sale_quantity !== undefined ? parseInt(max_sale_quantity) : existingProduct.max_sale_quantity,
            balance_start_date !== undefined ? balance_start_date : existingProduct.balance_start_date,
            balance_period_unit !== undefined ? balance_period_unit : existingProduct.balance_period_unit,
            balance_period_value !== undefined ? parseInt(balance_period_value) : existingProduct.balance_period_value,
            productId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update product error:', error);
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

        const isPreSale = product.is_pre_sale === 1;
        
        if (isPreSale) {
            const maxSaleQuantity = product.max_sale_quantity || 0;
            if (maxSaleQuantity > 0) {
                const soldQuantityResult = await getQuery(`
                    SELECT COALESCE(SUM(quantity), 0) as sold
                    FROM orders 
                    WHERE product_id = ? 
                    AND order_type = 'pre_sale'
                    AND status IN ('deposit_unpaid', 'deposit_paid', 'paid')
                `, [product_id]);
                const soldQuantity = soldQuantityResult.sold || 0;
                
                if (soldQuantity + quantity > maxSaleQuantity) {
                    return res.status(400).json({ 
                        error: '预售商品数量超出限制',
                        available: maxSaleQuantity - soldQuantity
                    });
                }
            }
        } else {
            if (product.stock < quantity) {
                return res.status(400).json({ error: '库存不足' });
            }
        }

        const totalPrice = product.price * quantity;
        
        let result;
        if (isPreSale) {
            const depositAmount = product.deposit_amount * quantity;
            const balanceAmount = totalPrice - depositAmount;
            
            const periodUnit = product.balance_period_unit || 'days';
            const periodValue = product.balance_period_value || 7;
            
            let balanceStartTime = null;
            let balanceDeadline = null;
            
            if (product.balance_start_date) {
                balanceStartTime = new Date(product.balance_start_date).toISOString();
            } else {
                balanceStartTime = new Date().toISOString();
            }
            
            if (periodUnit === 'minutes') {
                balanceDeadline = new Date(new Date(balanceStartTime).getTime() + periodValue * 60 * 1000).toISOString();
            } else {
                balanceDeadline = new Date(new Date(balanceStartTime).getTime() + periodValue * 24 * 60 * 60 * 1000).toISOString();
            }
            
            result = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status, 
                    order_type, deposit_amount, balance_amount, deposit_refundable, 
                    shipping_date, balance_deadline, balance_start_time)
                VALUES (?, ?, ?, ?, 'deposit_unpaid', 'pre_sale', ?, ?, ?, ?, ?, ?)
            `, [
                req.session.userId, product_id, quantity, totalPrice,
                depositAmount, balanceAmount, product.deposit_refundable,
                product.shipping_date, balanceDeadline, balanceStartTime
            ]);
        } else {
            result = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status, order_type)
                VALUES (?, ?, ?, ?, 'unpaid', 'normal')
            `, [req.session.userId, product_id, quantity, totalPrice]);
        }

        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [result.lastID]);

        res.json({ 
            success: true, 
            order: order,
            is_pre_sale: isPreSale
        });
    } catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({ error: '创建订单失败' });
    }
});

app.post('/api/orders/:id/pay', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    const { payment_type } = req.body;
    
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

        const isPreSale = order.order_type === 'pre_sale';
        let paymentAmount = 0;
        let newStatus = order.status;
        let updateFields = {};

        if (isPreSale) {
            if (order.status === 'deposit_unpaid') {
                paymentAmount = order.deposit_amount;
                newStatus = 'deposit_paid';
                updateFields = { 
                    status: 'deposit_paid', 
                    deposit_paid: 1 
                };
            } else if (order.status === 'deposit_paid' || order.status === 'balance_unpaid') {
                paymentAmount = order.balance_amount;
                newStatus = 'paid';
                updateFields = { 
                    status: 'paid', 
                    balance_paid: 1 
                };
            } else if (order.status === 'paid') {
                return res.status(400).json({ error: '订单已付款' });
            } else if (order.status === 'closed') {
                return res.status(400).json({ error: '订单已关闭' });
            }
        } else {
            if (order.status === 'paid') {
                return res.status(400).json({ error: '订单已付款' });
            }
            paymentAmount = order.total_price;
            newStatus = 'paid';
            updateFields = { status: 'paid' };
        }

        if (order.product_stock < order.quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < paymentAmount) {
            return res.status(400).json({ 
                error: '余额不足',
                required: paymentAmount,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [paymentAmount, req.session.userId]);
            
            if (newStatus === 'paid') {
                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            }

            const setClauses = Object.keys(updateFields).map(key => `${key} = ?`).join(', ');
            const params = [...Object.values(updateFields), orderId];
            await runQuery(`UPDATE orders SET ${setClauses} WHERE id = ?`, params);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                status: newStatus,
                payment_amount: paymentAmount,
                is_pre_sale: isPreSale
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

app.get('/api/admin/orders', isAdmin, async (req, res) => {
    try {
        const { order_type, status } = req.query;
        let sql = `
            SELECT o.*, p.name as product_name, p.image as product_image, 
                   u.username as user_name
            FROM orders o
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
            WHERE 1=1
        `;
        const params = [];
        
        if (order_type) {
            sql += ' AND o.order_type = ?';
            params.push(order_type);
        }
        if (status) {
            sql += ' AND o.status = ?';
            params.push(status);
        }
        sql += ' ORDER BY o.created_at DESC';
        
        const orders = await allQuery(sql, params);
        res.json(orders);
    } catch (error) {
        console.error('Admin orders error:', error);
        res.status(500).json({ error: '获取订单列表失败' });
    }
});

app.get('/api/admin/orders/statistics', isAdmin, async (req, res) => {
    try {
        const totalOrders = await getQuery('SELECT COUNT(*) as count FROM orders');
        const totalPreSaleOrders = await getQuery("SELECT COUNT(*) as count FROM orders WHERE order_type = 'pre_sale'");
        const totalNormalOrders = await getQuery("SELECT COUNT(*) as count FROM orders WHERE order_type = 'normal'");
        
        const paidOrders = await getQuery("SELECT COUNT(*) as count FROM orders WHERE status = 'paid'");
        const depositPaidOrders = await getQuery("SELECT COUNT(*) as count FROM orders WHERE status = 'deposit_paid'");
        const closedOrders = await getQuery("SELECT COUNT(*) as count FROM orders WHERE status = 'closed'");
        
        const totalRevenue = await getQuery("SELECT SUM(total_price) as total FROM orders WHERE status = 'paid'");
        
        const preSaleStats = await allQuery(`
            SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN status = 'deposit_paid' THEN 1 ELSE 0 END) as deposit_paid,
                SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) as fully_paid,
                SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) as closed,
                SUM(deposit_amount) as total_deposit,
                SUM(CASE WHEN status = 'paid' THEN total_price ELSE 0 END) as total_revenue
            FROM orders 
            WHERE order_type = 'pre_sale'
        `);

        res.json({
            total: totalOrders.count,
            pre_sale: totalPreSaleOrders.count,
            normal: totalNormalOrders.count,
            paid: paidOrders.count,
            deposit_paid: depositPaidOrders.count,
            closed: closedOrders.count,
            total_revenue: totalRevenue.total || 0,
            pre_sale_details: preSaleStats[0]
        });
    } catch (error) {
        console.error('Statistics error:', error);
        res.status(500).json({ error: '获取统计数据失败' });
    }
});

app.get('/api/admin/orders/export', isAdmin, async (req, res) => {
    try {
        const orders = await allQuery(`
            SELECT o.id, o.user_id, u.username, o.product_id, p.name as product_name,
                   o.order_type, o.status, o.quantity, o.total_price,
                   o.deposit_amount, o.balance_amount, o.deposit_paid, o.balance_paid,
                   o.deposit_refundable, o.shipping_date, o.balance_deadline,
                   o.created_at, o.closed_at
            FROM orders o
            JOIN products p ON o.product_id = p.id
            JOIN users u ON o.user_id = u.id
            ORDER BY o.created_at DESC
        `);

        const statusMap = {
            'unpaid': '未付款',
            'paid': '已付款',
            'deposit_unpaid': '定金未付',
            'deposit_paid': '定金已付',
            'balance_unpaid': '待付尾款',
            'closed': '已关闭'
        };

        const typeMap = {
            'normal': '普通订单',
            'pre_sale': '预售订单'
        };

        const csvHeader = ['订单号', '用户ID', '用户名', '商品ID', '商品名称', 
                           '订单类型', '订单状态', '数量', '总价', '定金', '尾款',
                           '定金是否已付', '尾款是否已付', '定金是否可退', 
                           '预计发货日期', '尾款截止时间', '创建时间', '关闭时间'];
        
        const csvRows = orders.map(order => [
            order.id,
            order.user_id,
            order.username,
            order.product_id,
            order.product_name,
            typeMap[order.order_type] || order.order_type,
            statusMap[order.status] || order.status,
            order.quantity,
            order.total_price,
            order.deposit_amount,
            order.balance_amount,
            order.deposit_paid ? '是' : '否',
            order.balance_paid ? '是' : '否',
            order.deposit_refundable ? '是' : '否',
            order.shipping_date || '',
            order.balance_deadline || '',
            order.created_at,
            order.closed_at || ''
        ]);

        const csvContent = [csvHeader, ...csvRows]
            .map(row => row.map(cell => `"${cell}"`).join(','))
            .join('\n');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename=orders.csv');
        res.send('\ufeff' + csvContent);
    } catch (error) {
        console.error('Export error:', error);
        res.status(500).json({ error: '导出订单失败' });
    }
});

async function checkBalanceDeadlines() {
    try {
        const now = new Date().toISOString();
        const overdueOrders = await allQuery(`
            SELECT o.*, u.username
            FROM orders o
            JOIN users u ON o.user_id = u.id
            WHERE o.order_type = 'pre_sale' 
            AND o.status = 'deposit_paid'
            AND o.balance_deadline < ?
        `, [now]);

        for (const order of overdueOrders) {
            await runQuery('BEGIN TRANSACTION');
            try {
                if (order.deposit_refundable === 1) {
                    await runQuery(
                        'UPDATE users SET balance = balance + ? WHERE id = ?',
                        [order.deposit_amount, order.user_id]
                    );
                }
                
                await runQuery(
                    "UPDATE orders SET status = 'closed', closed_at = ? WHERE id = ?",
                    [now, order.id]
                );

                await runQuery('COMMIT');
                console.log(`订单 #${order.id} 已关闭，用户: ${order.username}，定金${order.deposit_refundable ? '已退还' : '不予退还'}`);
            } catch (error) {
                await runQuery('ROLLBACK');
                console.error(`关闭订单 #${order.id} 失败:`, error);
            }
        }
    } catch (error) {
        console.error('检查尾款超时失败:', error);
    }
}

setInterval(checkBalanceDeadlines, 60000);

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
