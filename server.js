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
    const userId = req.session.userId;
    
    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ? AND o.user_id = ?
        `, [orderId, userId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status === 'paid') {
            return res.status(400).json({ error: '订单已付款' });
        }

        if (order.product_stock < order.quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const originalPrice = order.total_price;
        const bestDiscount = await getUserBestDiscount(userId);
        const finalPrice = calculateDiscountedPrice(originalPrice, bestDiscount);
        
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [userId]);

        if (user.balance < finalPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: finalPrice,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [finalPrice, userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            
            if (bestDiscount) {
                await runQuery(`
                    UPDATE orders 
                    SET status = ?, original_price = ?, total_price = ?, discount_record_id = ?
                    WHERE id = ?
                `, ['paid', originalPrice, finalPrice, bestDiscount.id, orderId]);
                await markDiscountAsUsed(bestDiscount.id);
            } else {
                await runQuery('UPDATE orders SET status = ? WHERE id = ?', ['paid', orderId]);
            }
            
            await addDrawChanceToUser(userId);
            
            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [userId]);
            const userChances = await getOrCreateUserDrawChances(userId);
            
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance,
                original_price: originalPrice,
                final_price: finalPrice,
                discount_applied: bestDiscount ? {
                    id: bestDiscount.id,
                    name: bestDiscount.prize_name,
                    discount_value: bestDiscount.discount_value,
                    discount_type: bestDiscount.discount_type
                } : null,
                new_draw_chance: 1,
                remaining_chances: userChances.remaining_chances
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Order pay error:', error);
        res.status(500).json({ error: '付款失败' });
    }
});

app.post('/api/purchase', isAuthenticated, async (req, res) => {
    const { product_id, quantity } = req.body;
    const userId = req.session.userId;
    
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

        const originalPrice = product.price * quantity;
        const bestDiscount = await getUserBestDiscount(userId);
        const finalPrice = calculateDiscountedPrice(originalPrice, bestDiscount);
        
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [userId]);

        if (user.balance < finalPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: finalPrice,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [finalPrice, userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [quantity, product_id]);
            
            const result = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, original_price, discount_record_id, status)
                VALUES (?, ?, ?, ?, ?, ?, 'paid')
            `, [userId, product_id, quantity, finalPrice, originalPrice, bestDiscount ? bestDiscount.id : null]);
            
            if (bestDiscount) {
                await markDiscountAsUsed(bestDiscount.id);
            }
            
            await addDrawChanceToUser(userId);
            
            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [userId]);
            const userChances = await getOrCreateUserDrawChances(userId);
            
            res.json({ 
                success: true, 
                order_id: result.lastID,
                new_balance: updatedUser.balance,
                original_price: originalPrice,
                final_price: finalPrice,
                discount_applied: bestDiscount ? {
                    id: bestDiscount.id,
                    name: bestDiscount.prize_name,
                    discount_value: bestDiscount.discount_value,
                    discount_type: bestDiscount.discount_type
                } : null,
                new_draw_chance: 1,
                remaining_chances: userChances.remaining_chances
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
    const { item_ids } = req.body;
    const userId = req.session.userId;

    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0) {
        return res.status(400).json({ error: '请选择要结算的商品' });
    }

    try {
        const cartItems = await allQuery(`
            SELECT c.*, p.name, p.image, p.price, p.stock
            FROM cart c
            JOIN products p ON c.product_id = p.id
            WHERE c.id IN (${item_ids.map(() => '?').join(',')}) AND c.user_id = ?
        `, [...item_ids, userId]);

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

        let originalTotalPrice = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemTotal = item.price * item.quantity;
            originalTotalPrice += itemTotal;
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                quantity: item.quantity,
                total_price: itemTotal
            });
        }

        const bestDiscount = await getUserBestDiscount(userId);
        const finalPrice = calculateDiscountedPrice(originalTotalPrice, bestDiscount);

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [userId]);
        if (user.balance < finalPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: finalPrice,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const orderIds = [];
            const discountRecordId = bestDiscount ? bestDiscount.id : null;
            
            for (let i = 0; i < cartItems.length; i++) {
                const item = cartItems[i];
                const itemTotal = item.price * item.quantity;
                const itemFinalPrice = bestDiscount ? 
                    (i === 0 ? calculateDiscountedPrice(originalTotalPrice, bestDiscount) : 0) : 
                    itemTotal;
                
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, original_price, discount_record_id, status)
                    VALUES (?, ?, ?, ?, ?, ?, 'paid')
                `, [
                    userId, 
                    item.product_id, 
                    item.quantity, 
                    bestDiscount ? (i === 0 ? finalPrice : itemTotal) : itemTotal, 
                    itemTotal,
                    (bestDiscount && i === 0) ? discountRecordId : null
                ]);
                orderIds.push(result.lastID);

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
            }

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [finalPrice, userId]);

            if (bestDiscount) {
                await markDiscountAsUsed(bestDiscount.id);
            }

            await addDrawChanceToUser(userId);

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [userId]);
            const userChances = await getOrCreateUserDrawChances(userId);
            
            res.json({ 
                success: true, 
                order_ids: orderIds,
                original_price: originalTotalPrice,
                total_price: finalPrice,
                new_balance: updatedUser.balance,
                discount_applied: bestDiscount ? {
                    id: bestDiscount.id,
                    name: bestDiscount.prize_name,
                    discount_value: bestDiscount.discount_value,
                    discount_type: bestDiscount.discount_type
                } : null,
                new_draw_chance: 1,
                remaining_chances: userChances.remaining_chances,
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

async function getOrCreateUserDrawChances(userId) {
    let userChances = await getQuery('SELECT * FROM user_draw_chances WHERE user_id = ?', [userId]);
    if (!userChances) {
        const config = await getQuery('SELECT default_chances FROM lucky_draw_config');
        const defaultChances = config ? config.default_chances : 3;
        await runQuery(`
            INSERT INTO user_draw_chances (user_id, remaining_chances, total_earned)
            VALUES (?, ?, ?)
        `, [userId, defaultChances, defaultChances]);
        userChances = await getQuery('SELECT * FROM user_draw_chances WHERE user_id = ?', [userId]);
    }
    return userChances;
}

async function addDrawChanceToUser(userId) {
    await getOrCreateUserDrawChances(userId);
    await runQuery(`
        UPDATE user_draw_chances 
        SET remaining_chances = remaining_chances + 1, total_earned = total_earned + 1, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
    `, [userId]);
}

async function getUserBestDiscount(userId) {
    const unusedPrizes = await allQuery(`
        SELECT dr.*, ldo.name as prize_name
        FROM draw_records dr
        JOIN lucky_draw_options ldo ON dr.option_id = ldo.id
        WHERE dr.user_id = ? AND dr.is_winner = 1 AND dr.is_used = 0
        ORDER BY dr.discount_value DESC
    `, [userId]);
    
    if (unusedPrizes.length === 0) {
        return null;
    }
    
    return unusedPrizes[0];
}

function calculateDiscountedPrice(originalPrice, discount) {
    if (!discount) return originalPrice;
    
    if (discount.discount_type === 'percentage') {
        return originalPrice * (1 - discount.discount_value / 100);
    } else if (discount.discount_type === 'fixed') {
        return Math.max(0, originalPrice - discount.discount_value);
    }
    return originalPrice;
}

async function markDiscountAsUsed(discountRecordId) {
    await runQuery(`
        UPDATE draw_records 
        SET is_used = 1, used_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `, [discountRecordId]);
}

app.get('/api/lucky-draw/config', async (req, res) => {
    try {
        const config = await getQuery('SELECT * FROM lucky_draw_config LIMIT 1');
        const options = await allQuery('SELECT * FROM lucky_draw_options ORDER BY sort_order ASC');
        
        let userInfo = null;
        if (req.session && req.session.userId) {
            const userChances = await getOrCreateUserDrawChances(req.session.userId);
            const unusedPrizes = await allQuery(`
                SELECT dr.*, ldo.name as prize_name
                FROM draw_records dr
                JOIN lucky_draw_options ldo ON dr.option_id = ldo.id
                WHERE dr.user_id = ? AND dr.is_winner = 1 AND dr.is_used = 0
                ORDER BY dr.discount_value DESC
            `, [req.session.userId]);
            
            userInfo = {
                remaining_chances: userChances.remaining_chances,
                unused_prizes: unusedPrizes
            };
        }
        
        res.json({
            is_active: config ? config.is_active === 1 : false,
            options: options,
            user_info: userInfo
        });
    } catch (error) {
        console.error('Get lucky draw config error:', error);
        res.status(500).json({ error: '获取抽奖配置失败' });
    }
});

app.post('/api/lucky-draw/admin/config', isAdmin, async (req, res) => {
    try {
        const { is_active, default_chances } = req.body;
        
        const existing = await getQuery('SELECT * FROM lucky_draw_config LIMIT 1');
        if (existing) {
            await runQuery(`
                UPDATE lucky_draw_config 
                SET is_active = ?, default_chances = ?, updated_at = CURRENT_TIMESTAMP
            `, [is_active ? 1 : 0, parseInt(default_chances) || 3]);
        } else {
            await runQuery(`
                INSERT INTO lucky_draw_config (is_active, default_chances)
                VALUES (?, ?)
            `, [is_active ? 1 : 0, parseInt(default_chances) || 3]);
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('Update lucky draw config error:', error);
        res.status(500).json({ error: '更新抽奖配置失败' });
    }
});

app.get('/api/lucky-draw/admin/options', isAdmin, async (req, res) => {
    try {
        const options = await allQuery('SELECT * FROM lucky_draw_options ORDER BY sort_order ASC');
        res.json(options);
    } catch (error) {
        console.error('Get lucky draw options error:', error);
        res.status(500).json({ error: '获取抽奖选项失败' });
    }
});

app.post('/api/lucky-draw/admin/options', isAdmin, async (req, res) => {
    try {
        const { name, discount_type, discount_value, probability, is_lose, sort_order } = req.body;
        
        if (!name) {
            return res.status(400).json({ error: '选项名称不能为空' });
        }
        
        const newProbability = parseInt(probability) || 10;
        if (newProbability < 0 || newProbability > 100) {
            return res.status(400).json({ error: '概率值必须在0-100之间' });
        }
        
        const existingOptions = await allQuery('SELECT probability FROM lucky_draw_options');
        const currentTotal = existingOptions.reduce((sum, opt) => sum + opt.probability, 0);
        
        if (currentTotal + newProbability > 100) {
            return res.status(400).json({ 
                error: `概率总和不能超过100%。当前总概率: ${currentTotal}%, 新增后: ${currentTotal + newProbability}%` 
            });
        }
        
        const result = await runQuery(`
            INSERT INTO lucky_draw_options (name, discount_type, discount_value, probability, is_lose, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [
            name,
            discount_type || 'percentage',
            parseFloat(discount_value) || 0,
            newProbability,
            is_lose ? 1 : 0,
            parseInt(sort_order) || 0
        ]);
        
        res.json({ success: true, option_id: result.lastID });
    } catch (error) {
        console.error('Add lucky draw option error:', error);
        res.status(500).json({ error: '添加抽奖选项失败' });
    }
});

app.put('/api/lucky-draw/admin/options/:id', isAdmin, async (req, res) => {
    try {
        const optionId = req.params.id;
        const { name, discount_type, discount_value, probability, is_lose, sort_order } = req.body;
        
        const existing = await getQuery('SELECT * FROM lucky_draw_options WHERE id = ?', [optionId]);
        if (!existing) {
            return res.status(404).json({ error: '选项不存在' });
        }
        
        const newProbability = probability !== undefined ? parseInt(probability) : existing.probability;
        if (newProbability < 0 || newProbability > 100) {
            return res.status(400).json({ error: '概率值必须在0-100之间' });
        }
        
        if (probability !== undefined && newProbability !== existing.probability) {
            const otherOptions = await allQuery('SELECT probability FROM lucky_draw_options WHERE id != ?', [optionId]);
            const currentTotal = otherOptions.reduce((sum, opt) => sum + opt.probability, 0);
            
            if (currentTotal + newProbability > 100) {
                return res.status(400).json({ 
                    error: `概率总和不能超过100%。其他选项总概率: ${currentTotal}%, 更新后: ${currentTotal + newProbability}%` 
                });
            }
        }
        
        await runQuery(`
            UPDATE lucky_draw_options 
            SET name = ?, discount_type = ?, discount_value = ?, probability = ?, is_lose = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [
            name || existing.name,
            discount_type || existing.discount_type,
            discount_value !== undefined ? parseFloat(discount_value) : existing.discount_value,
            newProbability,
            is_lose !== undefined ? (is_lose ? 1 : 0) : existing.is_lose,
            sort_order !== undefined ? parseInt(sort_order) : existing.sort_order,
            optionId
        ]);
        
        res.json({ success: true });
    } catch (error) {
        console.error('Update lucky draw option error:', error);
        res.status(500).json({ error: '更新抽奖选项失败' });
    }
});

app.delete('/api/lucky-draw/admin/options/:id', isAdmin, async (req, res) => {
    try {
        const optionId = req.params.id;
        
        const result = await runQuery('DELETE FROM lucky_draw_options WHERE id = ?', [optionId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '选项不存在' });
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('Delete lucky draw option error:', error);
        res.status(500).json({ error: '删除抽奖选项失败' });
    }
});

app.post('/api/lucky-draw/spin', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        
        const config = await getQuery('SELECT * FROM lucky_draw_config LIMIT 1');
        if (!config || config.is_active !== 1) {
            return res.status(400).json({ error: '抽奖活动未开启' });
        }
        
        const userChances = await getOrCreateUserDrawChances(userId);
        if (userChances.remaining_chances <= 0) {
            return res.status(400).json({ error: '抽奖机会不足，购物可获得更多抽奖机会' });
        }
        
        const options = await allQuery('SELECT * FROM lucky_draw_options ORDER BY sort_order ASC');
        if (options.length === 0) {
            return res.status(400).json({ error: '抽奖选项未配置' });
        }
        
        const totalProbability = options.reduce((sum, opt) => sum + opt.probability, 0);
        if (totalProbability === 0) {
            return res.status(400).json({ error: '抽奖概率配置错误' });
        }
        
        let random = Math.random() * 100;
        let selectedOption = null;
        let index = 0;
        let cumulative = 0;
        
        for (let i = 0; i < options.length; i++) {
            cumulative += options[i].probability;
            if (random < cumulative) {
                selectedOption = options[i];
                index = i;
                break;
            }
        }
        
        if (!selectedOption) {
            const loseOptions = options.filter(o => o.is_lose === 1);
            if (loseOptions.length > 0) {
                selectedOption = loseOptions[loseOptions.length - 1];
                index = options.indexOf(selectedOption);
            } else {
                selectedOption = options[options.length - 1];
                index = options.length - 1;
            }
        }
        
        await runQuery('BEGIN TRANSACTION');
        
        try {
            await runQuery(`
                UPDATE user_draw_chances 
                SET remaining_chances = remaining_chances - 1, total_used = total_used + 1, updated_at = CURRENT_TIMESTAMP
                WHERE user_id = ?
            `, [userId]);
            
            const isWinner = selectedOption.is_lose !== 1;
            const result = await runQuery(`
                INSERT INTO draw_records (user_id, option_id, is_winner, discount_value, discount_type, is_used)
                VALUES (?, ?, ?, ?, ?, 0)
            `, [
                userId,
                selectedOption.id,
                isWinner ? 1 : 0,
                isWinner ? selectedOption.discount_value : 0,
                selectedOption.discount_type
            ]);
            
            await runQuery('COMMIT');
            
            const updatedChances = await getQuery('SELECT remaining_chances FROM user_draw_chances WHERE user_id = ?', [userId]);
            
            res.json({
                success: true,
                prize: {
                    id: selectedOption.id,
                    name: selectedOption.name,
                    is_winner: isWinner,
                    discount_value: selectedOption.discount_value,
                    discount_type: selectedOption.discount_type
                },
                spin_index: index,
                remaining_chances: updatedChances.remaining_chances
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Spin lucky draw error:', error);
        res.status(500).json({ error: error.message || '抽奖失败' });
    }
});

app.get('/api/lucky-draw/my-prizes', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        
        const prizes = await allQuery(`
            SELECT dr.*, ldo.name as prize_name
            FROM draw_records dr
            JOIN lucky_draw_options ldo ON dr.option_id = ldo.id
            WHERE dr.user_id = ? AND dr.is_winner = 1
            ORDER BY dr.created_at DESC
        `, [userId]);
        
        res.json(prizes);
    } catch (error) {
        console.error('Get my prizes error:', error);
        res.status(500).json({ error: '获取中奖记录失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
