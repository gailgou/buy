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

        const originalPrice = product.price * quantity;
        
        const cartItem = [{
            id: 0,
            product_id: product.id,
            name: product.name,
            price: product.price,
            quantity: quantity,
            image: product.image,
            stock: product.stock
        }];
        
        const discountResult = calculateDiscounts(cartItem);
        
        const totalPrice = discountResult.final_total;
        const discountAmount = discountResult.discount_total;

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, quantity, total_price, original_price, discount_amount, status)
            VALUES (?, ?, ?, ?, ?, ?, 'unpaid')
        `, [req.session.userId, product_id, quantity, totalPrice, originalPrice, discountAmount]);

        const orderId = result.lastID;
        
        if (discountResult.applied_discounts.length > 0) {
            for (const discount of discountResult.applied_discounts) {
                await runQuery(`
                    INSERT INTO order_discounts (order_id, discount_id, discount_name, discount_type, original_amount, discount_amount, final_amount, discount_details)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `, [
                    orderId,
                    discount.discount_id || null,
                    discount.discount_name,
                    discount.type,
                    discount.original_amount || originalPrice,
                    discount.discount_amount || discountAmount,
                    totalPrice,
                    JSON.stringify(discount)
                ]);
            }
        }

        const order = await getQuery(`
            SELECT o.*, 
                   (SELECT GROUP_CONCAT(discount_name, ', ') FROM order_discounts WHERE order_id = o.id) as applied_discounts
            FROM orders o 
            WHERE o.id = ?
        `, [orderId]);

        res.json({ 
            success: true, 
            order: order,
            discount_info: discountResult
        });
    } catch (error) {
        console.error('Create order error:', error);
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

        const originalPrice = product.price * quantity;
        
        const cartItem = [{
            id: 0,
            product_id: product.id,
            name: product.name,
            price: product.price,
            quantity: quantity,
            image: product.image,
            stock: product.stock
        }];
        
        const discountResult = calculateDiscounts(cartItem);
        
        const totalPrice = discountResult.final_total;
        const discountAmount = discountResult.discount_total;
        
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
                INSERT INTO orders (user_id, product_id, quantity, total_price, original_price, discount_amount, status)
                VALUES (?, ?, ?, ?, ?, ?, 'paid')
            `, [req.session.userId, product_id, quantity, totalPrice, originalPrice, discountAmount]);

            const orderId = result.lastID;
            
            if (discountResult.applied_discounts.length > 0) {
                for (const discount of discountResult.applied_discounts) {
                    await runQuery(`
                        INSERT INTO order_discounts (order_id, discount_id, discount_name, discount_type, original_amount, discount_amount, final_amount, discount_details)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    `, [
                        orderId,
                        discount.discount_id || null,
                        discount.discount_name,
                        discount.type,
                        discount.original_amount || originalPrice,
                        discount.discount_amount || discountAmount,
                        totalPrice,
                        JSON.stringify(discount)
                    ]);
                }
            }

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: result.lastID,
                new_balance: updatedUser.balance,
                original_price: originalPrice,
                discount_amount: discountAmount,
                final_price: totalPrice,
                discount_info: discountResult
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

        const discountResult = await calculateDiscounts(cartItems);
        
        let originalTotal = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemOriginalTotal = item.price * item.quantity;
            originalTotal += itemOriginalTotal;
            
            const discountedItem = discountResult.items.find(i => i.id === item.id);
            const itemFinalPrice = discountedItem ? discountedItem.final_price : item.price;
            const itemFinalTotal = itemFinalPrice * item.quantity;
            const itemDiscountAmount = itemOriginalTotal - itemFinalTotal;
            
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                final_price: itemFinalPrice,
                quantity: item.quantity,
                original_total: itemOriginalTotal,
                discount_amount: itemDiscountAmount,
                final_total: itemFinalTotal,
                applied_discount: discountedItem ? discountedItem.applied_discount : null
            });
        }

        const totalPrice = discountResult.final_total;
        const discountAmount = discountResult.discount_total;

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
            for (const detail of orderDetails) {
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, original_price, discount_amount, status)
                    VALUES (?, ?, ?, ?, ?, ?, 'paid')
                `, [
                    req.session.userId, 
                    detail.product_id, 
                    detail.quantity, 
                    detail.final_total, 
                    detail.original_total, 
                    detail.discount_amount
                ]);
                
                const orderId = result.lastID;
                orderIds.push(orderId);
                
                if (detail.applied_discount) {
                    await runQuery(`
                        INSERT INTO order_discounts (order_id, discount_id, discount_name, discount_type, original_amount, discount_amount, final_amount, discount_details)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    `, [
                        orderId,
                        detail.applied_discount.id || null,
                        detail.applied_discount.name,
                        detail.applied_discount.type,
                        detail.original_total,
                        detail.discount_amount,
                        detail.final_total,
                        JSON.stringify(detail.applied_discount)
                    ]);
                }

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [detail.quantity, detail.product_id]);
            }

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalPrice, req.session.userId]);

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, req.session.userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                original_total: originalTotal,
                discount_amount: discountAmount,
                total_price: totalPrice,
                new_balance: updatedUser.balance,
                details: orderDetails,
                discount_info: discountResult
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

app.get('/api/discounts', isAdmin, async (req, res) => {
    try {
        const discounts = await allQuery(`
            SELECT * FROM discount_rules 
            ORDER BY created_at DESC
        `);
        
        for (const discount of discounts) {
            const products = await allQuery(`
                SELECT dp.*, p.name, p.price, p.image
                FROM discount_products dp
                JOIN products p ON dp.product_id = p.id
                WHERE dp.discount_id = ?
            `, [discount.id]);
            discount.products = products;
            discount.tiers = discount.tiers ? JSON.parse(discount.tiers) : [];
        }
        
        res.json(discounts);
    } catch (error) {
        console.error('Get discounts error:', error);
        res.status(500).json({ error: '获取折扣规则失败' });
    }
});

app.get('/api/discounts/:id', isAdmin, async (req, res) => {
    try {
        const discount = await getQuery(`
            SELECT * FROM discount_rules WHERE id = ?
        `, [req.params.id]);
        
        if (!discount) {
            return res.status(404).json({ error: '折扣规则不存在' });
        }
        
        discount.tiers = discount.tiers ? JSON.parse(discount.tiers) : [];
        
        const products = await allQuery(`
            SELECT dp.*, p.name, p.price, p.image
            FROM discount_products dp
            JOIN products p ON dp.product_id = p.id
            WHERE dp.discount_id = ?
        `, [discount.id]);
        
        discount.products = products;
        
        res.json(discount);
    } catch (error) {
        console.error('Get discount error:', error);
        res.status(500).json({ error: '获取折扣规则失败' });
    }
});

app.post('/api/discounts', isAdmin, async (req, res) => {
    try {
        const { name, type, description, tiers, threshold_type, threshold_value, is_active, start_time, end_time, products } = req.body;
        
        if (!name || !type) {
            return res.status(400).json({ error: '规则名称和类型不能为空' });
        }
        
        const validTypes = ['same_product', 'cross_product', 'combo'];
        if (!validTypes.includes(type)) {
            return res.status(400).json({ error: '无效的折扣类型' });
        }
        
        const tiersJson = tiers ? JSON.stringify(tiers) : null;
        
        const result = await runQuery(`
            INSERT INTO discount_rules (name, type, description, tiers, threshold_type, threshold_value, is_active, start_time, end_time)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [name, type, description || '', tiersJson, threshold_type || null, threshold_value || null, is_active ? 1 : 0, start_time || null, end_time || null]);
        
        const discountId = result.lastID;
        
        if (products && products.length > 0) {
            for (const prod of products) {
                try {
                    await runQuery(`
                        INSERT INTO discount_products (discount_id, product_id, combo_group)
                        VALUES (?, ?, ?)
                    `, [discountId, prod.product_id, prod.combo_group || 0]);
                } catch (e) {
                    console.error('Add product to discount error:', e);
                }
            }
        }
        
        res.json({ success: true, discount_id: discountId });
    } catch (error) {
        console.error('Create discount error:', error);
        res.status(500).json({ error: '创建折扣规则失败' });
    }
});

app.put('/api/discounts/:id', isAdmin, async (req, res) => {
    try {
        const discountId = req.params.id;
        const { name, type, description, tiers, threshold_type, threshold_value, is_active, start_time, end_time, products } = req.body;
        
        const existingDiscount = await getQuery('SELECT * FROM discount_rules WHERE id = ?', [discountId]);
        if (!existingDiscount) {
            return res.status(404).json({ error: '折扣规则不存在' });
        }
        
        const tiersJson = tiers !== undefined ? JSON.stringify(tiers) : existingDiscount.tiers;
        
        await runQuery(`
            UPDATE discount_rules 
            SET name = ?, type = ?, description = ?, tiers = ?, threshold_type = ?, threshold_value = ?, 
                is_active = ?, start_time = ?, end_time = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `, [
            name || existingDiscount.name,
            type || existingDiscount.type,
            description !== undefined ? description : existingDiscount.description,
            tiersJson,
            threshold_type !== undefined ? threshold_type : existingDiscount.threshold_type,
            threshold_value !== undefined ? threshold_value : existingDiscount.threshold_value,
            is_active !== undefined ? (is_active ? 1 : 0) : existingDiscount.is_active,
            start_time !== undefined ? start_time : existingDiscount.start_time,
            end_time !== undefined ? end_time : existingDiscount.end_time,
            discountId
        ]);
        
        if (products !== undefined) {
            await runQuery('DELETE FROM discount_products WHERE discount_id = ?', [discountId]);
            
            if (products.length > 0) {
                for (const prod of products) {
                    try {
                        await runQuery(`
                            INSERT INTO discount_products (discount_id, product_id, combo_group)
                            VALUES (?, ?, ?)
                        `, [discountId, prod.product_id, prod.combo_group || 0]);
                    } catch (e) {
                        console.error('Add product to discount error:', e);
                    }
                }
            }
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('Update discount error:', error);
        res.status(500).json({ error: '更新折扣规则失败' });
    }
});

app.delete('/api/discounts/:id', isAdmin, async (req, res) => {
    try {
        const discountId = req.params.id;
        
        await runQuery('DELETE FROM discount_products WHERE discount_id = ?', [discountId]);
        const result = await runQuery('DELETE FROM discount_rules WHERE id = ?', [discountId]);
        
        if (result.changes === 0) {
            return res.status(404).json({ error: '折扣规则不存在' });
        }
        
        res.json({ success: true });
    } catch (error) {
        console.error('Delete discount error:', error);
        res.status(500).json({ error: '删除折扣规则失败' });
    }
});

app.put('/api/discounts/:id/toggle', isAdmin, async (req, res) => {
    try {
        const discountId = req.params.id;
        
        const discount = await getQuery('SELECT * FROM discount_rules WHERE id = ?', [discountId]);
        if (!discount) {
            return res.status(404).json({ error: '折扣规则不存在' });
        }
        
        const newStatus = discount.is_active ? 0 : 1;
        await runQuery('UPDATE discount_rules SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [newStatus, discountId]);
        
        res.json({ success: true, is_active: newStatus === 1 });
    } catch (error) {
        console.error('Toggle discount error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.get('/api/discounts/combo/zone', async (req, res) => {
    try {
        const now = new Date().toISOString();
        const comboDiscounts = await allQuery(`
            SELECT * FROM discount_rules 
            WHERE type = 'combo' AND is_active = 1
            AND (start_time IS NULL OR start_time <= ?)
            AND (end_time IS NULL OR end_time >= ?)
            ORDER BY created_at DESC
        `, [now, now]);
        
        const result = [];
        
        for (const discount of comboDiscounts) {
            discount.tiers = discount.tiers ? JSON.parse(discount.tiers) : [];
            
            const products = await allQuery(`
                SELECT dp.*, p.name, p.price, p.image, p.stock
                FROM discount_products dp
                JOIN products p ON dp.product_id = p.id
                WHERE dp.discount_id = ?
                ORDER BY dp.combo_group, dp.id
            `, [discount.id]);
            
            const groupedProducts = {};
            for (const prod of products) {
                const group = prod.combo_group || 0;
                if (!groupedProducts[group]) {
                    groupedProducts[group] = [];
                }
                groupedProducts[group].push(prod);
            }
            
            result.push({
                ...discount,
                products: products,
                grouped_products: groupedProducts
            });
        }
        
        res.json(result);
    } catch (error) {
        console.error('Get combo zone error:', error);
        res.status(500).json({ error: '获取组合专区失败' });
    }
});

async function calculateDiscounts(cartItems) {
    const results = {
        original_total: 0,
        discount_total: 0,
        final_total: 0,
        applied_discounts: [],
        items: []
    };
    
    if (!cartItems || cartItems.length === 0) {
        return results;
    }
    
    for (const item of cartItems) {
        results.original_total += item.price * item.quantity;
        results.items.push({
            ...item,
            original_price: item.price,
            discount_amount: 0,
            final_price: item.price,
            applied_discount: null
        });
    }
    
    const now = new Date().toISOString();
    
    await calculateSameProductDiscounts(cartItems, results, now);
    await calculateCrossProductDiscounts(cartItems, results, now);
    await calculateComboDiscounts(cartItems, results, now);
    
    results.final_total = results.original_total - results.discount_total;
    results.final_total = Math.max(0, results.final_total);
    
    return results;
}

async function calculateSameProductDiscounts(cartItems, results, now) {
    for (const item of cartItems) {
        const sameProductDiscounts = await allQuery(`
            SELECT dr.*
            FROM discount_rules dr
            WHERE dr.type = 'same_product' 
            AND dr.is_active = 1
            AND (dr.start_time IS NULL OR dr.start_time <= ?)
            AND (dr.end_time IS NULL OR dr.end_time >= ?)
            AND (
                NOT EXISTS (SELECT 1 FROM discount_products dp WHERE dp.discount_id = dr.id)
                OR EXISTS (SELECT 1 FROM discount_products dp WHERE dp.discount_id = dr.id AND dp.product_id = ?)
            )
            ORDER BY dr.created_at DESC
        `, [now, now, item.product_id]);
        
        for (const discount of sameProductDiscounts) {
            const tiers = discount.tiers ? JSON.parse(discount.tiers) : [];
            if (tiers.length === 0) continue;
            
            tiers.sort((a, b) => b.quantity - a.quantity);
            
            let applicableTier = null;
            for (const tier of tiers) {
                if (item.quantity >= tier.quantity) {
                    applicableTier = tier;
                    break;
                }
            }
            
            if (!applicableTier) continue;
            
            if (discount.threshold_type && discount.threshold_value) {
                const itemTotal = item.price * item.quantity;
                if (discount.threshold_type === 'amount' && itemTotal < discount.threshold_value) {
                    continue;
                }
                if (discount.threshold_type === 'quantity' && item.quantity < discount.threshold_value) {
                    continue;
                }
            }
            
            const discountRate = applicableTier.discount;
            const itemOriginalTotal = item.price * item.quantity;
            const itemDiscountAmount = itemOriginalTotal * (1 - discountRate);
            
            const resultItem = results.items.find(i => i.id === item.id);
            if (resultItem) {
                resultItem.discount_amount += itemDiscountAmount;
                resultItem.final_price = resultItem.original_price * discountRate;
                resultItem.applied_discount = {
                    id: discount.id,
                    name: discount.name,
                    type: discount.type,
                    tier: applicableTier,
                    discount_rate: discountRate
                };
            }
            
            results.discount_total += itemDiscountAmount;
            results.applied_discounts.push({
                discount_id: discount.id,
                discount_name: discount.name,
                type: discount.type,
                product_id: item.product_id,
                product_name: item.name,
                quantity: item.quantity,
                tier: applicableTier,
                original_amount: itemOriginalTotal,
                discount_amount: itemDiscountAmount,
                discount_rate: discountRate
            });
            
            break;
        }
    }
}

async function calculateCrossProductDiscounts(cartItems, results, now) {
    const crossDiscounts = await allQuery(`
        SELECT * FROM discount_rules 
        WHERE type = 'cross_product' 
        AND is_active = 1
        AND (start_time IS NULL OR start_time <= ?)
        AND (end_time IS NULL OR end_time >= ?)
        ORDER BY created_at DESC
    `, [now, now]);
    
    for (const discount of crossDiscounts) {
        const discountProducts = await allQuery(`
            SELECT product_id FROM discount_products WHERE discount_id = ?
        `, [discount.id]);
        
        const discountProductIds = discountProducts.map(p => p.product_id);
        
        const applicableItems = cartItems.filter(item => 
            discountProductIds.length === 0 || discountProductIds.includes(item.product_id)
        );
        
        if (applicableItems.length === 0) continue;
        
        const distinctProductCount = applicableItems.length;
        const totalQuantity = applicableItems.reduce((sum, item) => sum + item.quantity, 0);
        const totalAmount = applicableItems.reduce((sum, item) => sum + (item.price * item.quantity), 0);
        
        if (discount.threshold_type && discount.threshold_value) {
            if (discount.threshold_type === 'amount' && totalAmount < discount.threshold_value) {
                continue;
            }
            if (discount.threshold_type === 'quantity' && distinctProductCount < discount.threshold_value) {
                continue;
            }
        }
        
        const tiers = discount.tiers ? JSON.parse(discount.tiers) : [];
        if (tiers.length === 0) continue;
        
        tiers.sort((a, b) => b.quantity - a.quantity);
        
        let applicableTier = null;
        for (const tier of tiers) {
            if (distinctProductCount >= tier.quantity) {
                applicableTier = tier;
                break;
            }
        }
        
        if (!applicableTier) continue;
        
        const discountRate = applicableTier.discount;
        
        for (const item of applicableItems) {
            const itemOriginalTotal = item.price * item.quantity;
            const itemDiscountAmount = itemOriginalTotal * (1 - discountRate);
            
            const resultItem = results.items.find(i => i.id === item.id);
            if (resultItem && !resultItem.applied_discount) {
                resultItem.discount_amount += itemDiscountAmount;
                resultItem.final_price = resultItem.original_price * discountRate;
                resultItem.applied_discount = {
                    id: discount.id,
                    name: discount.name,
                    type: discount.type,
                    tier: applicableTier,
                    discount_rate: discountRate
                };
                
                results.discount_total += itemDiscountAmount;
            }
        }
        
        results.applied_discounts.push({
            discount_id: discount.id,
            discount_name: discount.name,
            type: discount.type,
            distinct_product_count: distinctProductCount,
            total_quantity: totalQuantity,
            total_amount: totalAmount,
            tier: applicableTier,
            discount_rate: discountRate
        });
        
        break;
    }
}

async function calculateComboDiscounts(cartItems, results, now) {
    const comboDiscounts = await allQuery(`
        SELECT * FROM discount_rules 
        WHERE type = 'combo' 
        AND is_active = 1
        AND (start_time IS NULL OR start_time <= ?)
        AND (end_time IS NULL OR end_time >= ?)
        ORDER BY created_at DESC
    `, [now, now]);
    
    for (const discount of comboDiscounts) {
        const discountProducts = await allQuery(`
            SELECT dp.*, p.name, p.price
            FROM discount_products dp
            JOIN products p ON dp.product_id = p.id
            WHERE dp.discount_id = ?
            ORDER BY dp.combo_group, dp.id
        `, [discount.id]);
        
        if (discountProducts.length === 0) continue;
        
        const groupedProducts = {};
        for (const prod of discountProducts) {
            const group = prod.combo_group || 0;
            if (!groupedProducts[group]) {
                groupedProducts[group] = [];
            }
            groupedProducts[group].push(prod);
        }
        
        const groups = Object.keys(groupedProducts).map(Number).sort((a, b) => a - b);
        if (groups.length === 0) continue;
        
        const tiers = discount.tiers ? JSON.parse(discount.tiers) : [];
        if (tiers.length === 0) continue;
        
        tiers.sort((a, b) => b.quantity - a.quantity);
        
        let applicableTier = null;
        for (const tier of tiers) {
            const groupComboCount = tier.quantity;
            
            let canApply = true;
            for (const group of groups) {
                const groupProds = groupedProducts[group];
                const cartGroupProds = cartItems.filter(item => 
                    groupProds.some(gp => gp.product_id === item.product_id)
                );
                
                const totalQty = cartGroupProds.reduce((sum, item) => sum + item.quantity, 0);
                if (totalQty < groupComboCount) {
                    canApply = false;
                    break;
                }
            }
            
            if (canApply) {
                applicableTier = tier;
                break;
            }
        }
        
        if (!applicableTier) continue;
        
        const discountRate = applicableTier.discount;
        const comboCount = applicableTier.quantity;
        
        for (const group of groups) {
            const groupProds = groupedProducts[group];
            const cartGroupProds = cartItems.filter(item => 
                groupProds.some(gp => gp.product_id === item.product_id)
            );
            
            for (const item of cartGroupProds) {
                const applyQty = Math.min(item.quantity, comboCount);
                const itemOriginalTotal = item.price * applyQty;
                const itemDiscountAmount = itemOriginalTotal * (1 - discountRate);
                
                const resultItem = results.items.find(i => i.id === item.id);
                if (resultItem && !resultItem.applied_discount) {
                    resultItem.discount_amount += itemDiscountAmount;
                    resultItem.final_price = resultItem.original_price * discountRate;
                    resultItem.applied_discount = {
                        id: discount.id,
                        name: discount.name,
                        type: discount.type,
                        tier: applicableTier,
                        discount_rate: discountRate
                    };
                    
                    results.discount_total += itemDiscountAmount;
                }
            }
        }
        
        results.applied_discounts.push({
            discount_id: discount.id,
            discount_name: discount.name,
            type: discount.type,
            combo_count: comboCount,
            tier: applicableTier,
            discount_rate: discountRate
        });
        
        break;
    }
}

function allQuerySync(sql, params = []) {
    const db = require('./database').db;
    const sqlite3 = require('sqlite3').verbose();
    
    let result = [];
    db.serialize(() => {
        const stmt = db.prepare(sql);
        stmt.all(params || [], (err, rows) => {
            if (!err) {
                result = rows;
            }
        });
        stmt.finalize();
    });
    
    return result;
}

app.get('/api/cart/discounts', async (req, res) => {
    try {
        const itemIds = req.query.item_ids ? req.query.item_ids.split(',').map(Number) : null;
        let cartItems;
        
        if (req.session && req.session.userId) {
            if (itemIds && itemIds.length > 0) {
                cartItems = await allQuery(`
                    SELECT c.*, p.name, p.image, p.price, p.stock
                    FROM cart c
                    JOIN products p ON c.product_id = p.id
                    WHERE c.user_id = ? AND c.id IN (${itemIds.map(() => '?').join(',')})
                    ORDER BY c.created_at DESC
                `, [req.session.userId, ...itemIds]);
            } else {
                cartItems = await allQuery(`
                    SELECT c.*, p.name, p.image, p.price, p.stock
                    FROM cart c
                    JOIN products p ON c.product_id = p.id
                    WHERE c.user_id = ?
                    ORDER BY c.created_at DESC
                `, [req.session.userId]);
            }
        } else if (req.session && req.session.sessionId) {
            if (itemIds && itemIds.length > 0) {
                cartItems = await allQuery(`
                    SELECT c.*, p.name, p.image, p.price, p.stock
                    FROM cart c
                    JOIN products p ON c.product_id = p.id
                    WHERE c.session_id = ? AND c.id IN (${itemIds.map(() => '?').join(',')})
                    ORDER BY c.created_at DESC
                `, [req.session.sessionId, ...itemIds]);
            } else {
                cartItems = await allQuery(`
                    SELECT c.*, p.name, p.image, p.price, p.stock
                    FROM cart c
                    JOIN products p ON c.product_id = p.id
                    WHERE c.session_id = ?
                    ORDER BY c.created_at DESC
                `, [req.session.sessionId]);
            }
        } else {
            cartItems = [];
        }
        
        const discountResult = await calculateDiscounts(cartItems);
        
        res.json(discountResult);
    } catch (error) {
        console.error('Calculate cart discounts error:', error);
        res.status(500).json({ error: '计算折扣失败' });
    }
});

app.post('/api/cart/add-combo', async (req, res) => {
    const { discount_id } = req.body;
    
    if (!discount_id) {
        return res.status(400).json({ error: '请指定组合折扣ID' });
    }
    
    try {
        const discount = await getQuery(`
            SELECT * FROM discount_rules 
            WHERE id = ? AND type = 'combo' AND is_active = 1
        `, [discount_id]);
        
        if (!discount) {
            return res.status(404).json({ error: '组合活动不存在或已结束' });
        }
        
        const comboProducts = await allQuery(`
            SELECT dp.*, p.name, p.stock
            FROM discount_products dp
            JOIN products p ON dp.product_id = p.id
            WHERE dp.discount_id = ?
        `, [discount_id]);
        
        if (comboProducts.length === 0) {
            return res.status(400).json({ error: '该组合暂无商品' });
        }
        
        if (!req.session.sessionId) {
            req.session.sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        }
        
        let addedCount = 0;
        const errors = [];
        
        for (const prod of comboProducts) {
            if (prod.stock < 1) {
                errors.push(`${prod.name} 库存不足`);
                continue;
            }
            
            try {
                if (req.session && req.session.userId) {
                    const existingItem = await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ?', [req.session.userId, prod.product_id]);
                    if (existingItem) {
                        await runQuery('UPDATE cart SET quantity = quantity + 1 WHERE user_id = ? AND product_id = ?', [req.session.userId, prod.product_id]);
                    } else {
                        await runQuery('INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, 1)', [req.session.userId, prod.product_id]);
                    }
                } else {
                    const existingItem = await getQuery('SELECT * FROM cart WHERE session_id = ? AND product_id = ?', [req.session.sessionId, prod.product_id]);
                    if (existingItem) {
                        await runQuery('UPDATE cart SET quantity = quantity + 1 WHERE session_id = ? AND product_id = ?', [req.session.sessionId, prod.product_id]);
                    } else {
                        await runQuery('INSERT INTO cart (session_id, product_id, quantity) VALUES (?, ?, 1)', [req.session.sessionId, prod.product_id]);
                    }
                }
                addedCount++;
            } catch (e) {
                errors.push(`添加 ${prod.name} 失败`);
            }
        }
        
        if (addedCount === 0) {
            return res.status(400).json({ error: errors.join('; ') });
        }
        
        res.json({ 
            success: true, 
            added_count: addedCount,
            total_count: comboProducts.length,
            errors: errors.length > 0 ? errors : null
        });
    } catch (error) {
        console.error('Add combo to cart error:', error);
        res.status(500).json({ error: '添加组合到购物车失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
