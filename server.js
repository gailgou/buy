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

        const productIds = cartItems.map(item => item.product_id);
        const placeholders = productIds.map(() => '?').join(',');
        
        const promotionProducts = await allQuery(`
            SELECT pp.product_id, 
                   pr.id as promotion_id, pr.name as promotion_name,
                   r.id as rule_id, r.rule_type, r.discount_type, r.discount_value, 
                   r.min_quantity, r.min_amount, r.priority, r.can_stack
            FROM promotion_products pp
            JOIN promotions pr ON pp.promotion_id = pr.id
            JOIN promotion_rules r ON pr.id = r.promotion_id
            WHERE pp.product_id IN (${placeholders})
            AND pr.status = 1
            AND pr.start_time <= datetime('now')
            AND pr.end_time >= datetime('now')
            ORDER BY r.priority DESC
        `, productIds);

        function calculateItemDiscount(item, rules) {
            const itemRules = rules.filter(r => r.product_id === item.product_id);
            
            const originalTotal = item.price * item.quantity;
            let discountAmount = 0;
            let finalTotal = originalTotal;
            const appliedRules = [];

            if (itemRules.length > 0) {
                const sortedRules = itemRules.sort((a, b) => b.priority - a.priority);
                
                let remainingAmount = originalTotal;
                let remainingQuantity = item.quantity;
                
                for (const rule of sortedRules) {
                    let canApply = false;
                    let ruleDiscount = 0;
                    
                    if (rule.rule_type === 'single_discount') {
                        if (remainingQuantity >= rule.min_quantity) {
                            canApply = true;
                            if (rule.discount_type === 'percentage') {
                                ruleDiscount = remainingAmount * (1 - rule.discount_value / 100);
                            } else {
                                ruleDiscount = Math.min(rule.discount_value, remainingAmount);
                            }
                        }
                    } else if (rule.rule_type === 'multi_buy') {
                        if (remainingQuantity >= rule.min_quantity) {
                            canApply = true;
                            if (rule.discount_type === 'percentage') {
                                ruleDiscount = remainingAmount * (1 - rule.discount_value / 100);
                            } else {
                                ruleDiscount = Math.min(rule.discount_value, remainingAmount);
                            }
                        }
                    } else if (rule.rule_type === 'full_reduction') {
                        if (remainingAmount >= rule.min_amount) {
                            canApply = true;
                            if (rule.discount_type === 'percentage') {
                                ruleDiscount = remainingAmount * (1 - rule.discount_value / 100);
                            } else {
                                ruleDiscount = Math.min(rule.discount_value, remainingAmount);
                            }
                        }
                    }

                    if (canApply && ruleDiscount > 0) {
                        appliedRules.push({
                            promotion_id: rule.promotion_id,
                            promotion_name: rule.promotion_name,
                            rule_type: rule.rule_type,
                            discount_type: rule.discount_type,
                            discount_value: rule.discount_value,
                            discount_amount: ruleDiscount
                        });
                        
                        discountAmount += ruleDiscount;
                        finalTotal -= ruleDiscount;
                        
                        if (!rule.can_stack) {
                            break;
                        }
                        
                        remainingAmount = finalTotal;
                    }
                }
            }

            return {
                original_total: originalTotal,
                discount_amount: discountAmount,
                final_total: finalTotal,
                applied_rules: appliedRules
            };
        }

        let originalTotal = 0;
        let discountTotal = 0;
        let finalTotal = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const discountInfo = calculateItemDiscount(item, promotionProducts);
            originalTotal += discountInfo.original_total;
            discountTotal += discountInfo.discount_amount;
            finalTotal += discountInfo.final_total;
            
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                quantity: item.quantity,
                original_total: discountInfo.original_total,
                discount_amount: discountInfo.discount_amount,
                final_total: discountInfo.final_total,
                applied_rules: discountInfo.applied_rules
            });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < finalTotal) {
            return res.status(400).json({ 
                error: '余额不足',
                required: finalTotal,
                current: user.balance,
                original_total: originalTotal,
                discount_total: discountTotal
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const orderIds = [];
            for (const item of cartItems) {
                const discountInfo = calculateItemDiscount(item, promotionProducts);
                const itemFinalPrice = discountInfo.final_total;
                
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                    VALUES (?, ?, ?, ?, 'paid')
                `, [req.session.userId, item.product_id, item.quantity, itemFinalPrice]);
                orderIds.push(result.lastID);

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
                discount_total: discountTotal,
                final_total: finalTotal,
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

app.get('/api/promotions', async (req, res) => {
    try {
        const promotions = await allQuery(`
            SELECT * FROM promotions ORDER BY created_at DESC
        `);
        
        for (const promotion of promotions) {
            promotion.rules = await allQuery(`
                SELECT * FROM promotion_rules WHERE promotion_id = ? ORDER BY priority DESC
            `, [promotion.id]);
            
            promotion.products = await allQuery(`
                SELECT p.* FROM products p
                JOIN promotion_products pp ON p.id = pp.product_id
                WHERE pp.promotion_id = ?
            `, [promotion.id]);
        }
        
        res.json(promotions);
    } catch (error) {
        console.error('Get promotions error:', error);
        res.status(500).json({ error: '获取活动列表失败' });
    }
});

app.get('/api/promotions/active', async (req, res) => {
    try {
        const now = new Date().toISOString();
        const promotions = await allQuery(`
            SELECT * FROM promotions 
            WHERE status = 1 
            AND start_time <= datetime('now')
            AND end_time >= datetime('now')
            ORDER BY created_at DESC
        `);
        
        for (const promotion of promotions) {
            promotion.rules = await allQuery(`
                SELECT * FROM promotion_rules WHERE promotion_id = ? ORDER BY priority DESC
            `, [promotion.id]);
            
            promotion.products = await allQuery(`
                SELECT p.* FROM products p
                JOIN promotion_products pp ON p.id = pp.product_id
                WHERE pp.promotion_id = ?
            `, [promotion.id]);
        }
        
        res.json(promotions);
    } catch (error) {
        console.error('Get active promotions error:', error);
        res.status(500).json({ error: '获取活动列表失败' });
    }
});

app.get('/api/promotions/:id', async (req, res) => {
    try {
        const promotion = await getQuery('SELECT * FROM promotions WHERE id = ?', [req.params.id]);
        
        if (!promotion) {
            return res.status(404).json({ error: '活动不存在' });
        }
        
        promotion.rules = await allQuery(`
            SELECT * FROM promotion_rules WHERE promotion_id = ? ORDER BY priority DESC
        `, [promotion.id]);
        
        promotion.products = await allQuery(`
            SELECT p.* FROM products p
            JOIN promotion_products pp ON p.id = pp.product_id
            WHERE pp.promotion_id = ?
        `, [promotion.id]);
        
        res.json(promotion);
    } catch (error) {
        console.error('Get promotion error:', error);
        res.status(500).json({ error: '获取活动详情失败' });
    }
});

app.post('/api/promotions', isAdmin, async (req, res) => {
    const { name, description, start_time, end_time, status, scroll_interval, rules, product_ids } = req.body;
    
    if (!name || !start_time || !end_time) {
        return res.status(400).json({ error: '活动名称和时间是必填项' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO promotions (name, description, start_time, end_time, status, scroll_interval)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            name, 
            description || '', 
            start_time, 
            end_time, 
            status !== undefined ? status : 1, 
            scroll_interval || 3000
        ]);
        
        const promotionId = result.lastID;
        
        if (rules && Array.isArray(rules)) {
            for (const rule of rules) {
                await runQuery(`
                    INSERT INTO promotion_rules (promotion_id, rule_type, discount_type, discount_value, min_quantity, min_amount, priority, can_stack)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    promotionId,
                    rule.rule_type,
                    rule.discount_type,
                    rule.discount_value,
                    rule.min_quantity || 1,
                    rule.min_amount || 0,
                    rule.priority || 0,
                    rule.can_stack ? 1 : 0
                ]);
            }
        }
        
        if (product_ids && Array.isArray(product_ids)) {
            for (const productId of product_ids) {
                try {
                    await runQuery(`
                        INSERT INTO promotion_products (promotion_id, product_id)
                        VALUES (?, ?)
                    `, [promotionId, productId]);
                } catch (e) {
                }
            }
        }
        
        res.json({ success: true, promotion_id: promotionId });
    } catch (error) {
        console.error('Create promotion error:', error);
        res.status(500).json({ error: '创建活动失败' });
    }
});

app.put('/api/promotions/:id', isAdmin, async (req, res) => {
    const { name, description, start_time, end_time, status, scroll_interval, rules, product_ids } = req.body;
    const promotionId = req.params.id;

    try {
        const existingPromotion = await getQuery('SELECT * FROM promotions WHERE id = ?', [promotionId]);
        if (!existingPromotion) {
            return res.status(404).json({ error: '活动不存在' });
        }

        await runQuery(`
            UPDATE promotions 
            SET name = ?, description = ?, start_time = ?, end_time = ?, status = ?, scroll_interval = ?, updated_at = datetime('now')
            WHERE id = ?
        `, [
            name || existingPromotion.name,
            description !== undefined ? description : existingPromotion.description,
            start_time || existingPromotion.start_time,
            end_time || existingPromotion.end_time,
            status !== undefined ? status : existingPromotion.status,
            scroll_interval !== undefined ? scroll_interval : existingPromotion.scroll_interval,
            promotionId
        ]);
        
        if (rules !== undefined) {
            await runQuery('DELETE FROM promotion_rules WHERE promotion_id = ?', [promotionId]);
            
            if (Array.isArray(rules)) {
                for (const rule of rules) {
                    await runQuery(`
                        INSERT INTO promotion_rules (promotion_id, rule_type, discount_type, discount_value, min_quantity, min_amount, priority, can_stack)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    `, [
                        promotionId,
                        rule.rule_type,
                        rule.discount_type,
                        rule.discount_value,
                        rule.min_quantity || 1,
                        rule.min_amount || 0,
                        rule.priority || 0,
                        rule.can_stack ? 1 : 0
                    ]);
                }
            }
        }
        
        if (product_ids !== undefined) {
            await runQuery('DELETE FROM promotion_products WHERE promotion_id = ?', [promotionId]);
            
            if (Array.isArray(product_ids)) {
                for (const productId of product_ids) {
                    try {
                        await runQuery(`
                            INSERT INTO promotion_products (promotion_id, product_id)
                            VALUES (?, ?)
                        `, [promotionId, productId]);
                    } catch (e) {
                    }
                }
            }
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('Update promotion error:', error);
        res.status(500).json({ error: '更新活动失败' });
    }
});

app.delete('/api/promotions/:id', isAdmin, async (req, res) => {
    const promotionId = req.params.id;
    
    try {
        await runQuery('BEGIN TRANSACTION');
        
        await runQuery('DELETE FROM promotion_products WHERE promotion_id = ?', [promotionId]);
        await runQuery('DELETE FROM promotion_rules WHERE promotion_id = ?', [promotionId]);
        const result = await runQuery('DELETE FROM promotions WHERE id = ?', [promotionId]);
        
        if (result.changes === 0) {
            await runQuery('ROLLBACK');
            return res.status(404).json({ error: '活动不存在' });
        }
        
        await runQuery('COMMIT');
        res.json({ success: true });
    } catch (error) {
        await runQuery('ROLLBACK');
        console.error('Delete promotion error:', error);
        res.status(500).json({ error: '删除活动失败' });
    }
});

app.get('/api/promotions/products/with-promotions', async (req, res) => {
    try {
        const now = new Date().toISOString();
        
        const products = await allQuery(`
            SELECT DISTINCT p.*,
                json_group_array(
                    json_object(
                        'promotion_id', pr.id,
                        'promotion_name', pr.name,
                        'start_time', pr.start_time,
                        'end_time', pr.end_time,
                        'scroll_interval', pr.scroll_interval
                    )
                ) as promotions
            FROM products p
            LEFT JOIN promotion_products pp ON p.id = pp.product_id
            LEFT JOIN promotions pr ON pp.promotion_id = pr.id 
                AND pr.status = 1 
                AND pr.start_time <= datetime('now')
                AND pr.end_time >= datetime('now')
            GROUP BY p.id
            ORDER BY p.created_at DESC
        `);
        
        for (const product of products) {
            if (product.promotions) {
                product.promotions = JSON.parse(product.promotions).filter(p => p.promotion_id !== null);
            } else {
                product.promotions = [];
            }
        }
        
        res.json(products);
    } catch (error) {
        console.error('Get products with promotions error:', error);
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.post('/api/promotions/calculate-discount', async (req, res) => {
    const { items } = req.body;
    
    if (!items || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: '商品列表不能为空' });
    }

    try {
        const result = {
            original_total: 0,
            discount_total: 0,
            final_total: 0,
            details: []
        };

        const productIds = items.map(item => item.product_id);
        const placeholders = productIds.map(() => '?').join(',');
        
        const promotionProducts = await allQuery(`
            SELECT pp.product_id, 
                   pr.id as promotion_id, pr.name as promotion_name, pr.start_time, pr.end_time,
                   r.id as rule_id, r.rule_type, r.discount_type, r.discount_value, 
                   r.min_quantity, r.min_amount, r.priority, r.can_stack
            FROM promotion_products pp
            JOIN promotions pr ON pp.promotion_id = pr.id
            JOIN promotion_rules r ON pr.id = r.promotion_id
            WHERE pp.product_id IN (${placeholders})
            AND pr.status = 1
            AND pr.start_time <= datetime('now')
            AND pr.end_time >= datetime('now')
            ORDER BY r.priority DESC
        `, productIds);

        for (const item of items) {
            const productPromotions = promotionProducts.filter(p => p.product_id === item.product_id);
            
            const itemResult = {
                product_id: item.product_id,
                quantity: item.quantity,
                original_price: item.price,
                original_total: item.price * item.quantity,
                discount_amount: 0,
                final_total: item.price * item.quantity,
                applied_rules: []
            };

            if (productPromotions.length > 0) {
                const sortedRules = productPromotions.sort((a, b) => b.priority - a.priority);
                
                let remainingAmount = itemResult.original_total;
                let remainingQuantity = item.quantity;
                
                for (const rule of sortedRules) {
                    let canApply = false;
                    let discountAmount = 0;
                    
                    if (rule.rule_type === 'single_discount') {
                        if (remainingQuantity >= rule.min_quantity) {
                            canApply = true;
                            if (rule.discount_type === 'percentage') {
                                discountAmount = remainingAmount * (1 - rule.discount_value / 100);
                            } else {
                                discountAmount = Math.min(rule.discount_value, remainingAmount);
                            }
                        }
                    } else if (rule.rule_type === 'multi_buy') {
                        if (remainingQuantity >= rule.min_quantity) {
                            canApply = true;
                            if (rule.discount_type === 'percentage') {
                                discountAmount = remainingAmount * (1 - rule.discount_value / 100);
                            } else {
                                discountAmount = Math.min(rule.discount_value, remainingAmount);
                            }
                        }
                    } else if (rule.rule_type === 'full_reduction') {
                        if (remainingAmount >= rule.min_amount) {
                            canApply = true;
                            if (rule.discount_type === 'percentage') {
                                discountAmount = remainingAmount * (1 - rule.discount_value / 100);
                            } else {
                                discountAmount = Math.min(rule.discount_value, remainingAmount);
                            }
                        }
                    }

                    if (canApply && discountAmount > 0) {
                        itemResult.applied_rules.push({
                            promotion_id: rule.promotion_id,
                            promotion_name: rule.promotion_name,
                            rule_type: rule.rule_type,
                            discount_type: rule.discount_type,
                            discount_value: rule.discount_value,
                            discount_amount: discountAmount
                        });
                        
                        itemResult.discount_amount += discountAmount;
                        itemResult.final_total -= discountAmount;
                        
                        if (!rule.can_stack) {
                            break;
                        }
                        
                        remainingAmount = itemResult.final_total;
                    }
                }
            }

            result.original_total += itemResult.original_total;
            result.discount_total += itemResult.discount_amount;
            result.final_total += itemResult.final_total;
            result.details.push(itemResult);
        }

        res.json(result);
    } catch (error) {
        console.error('Calculate discount error:', error);
        res.status(500).json({ error: '计算优惠失败' });
    }
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
