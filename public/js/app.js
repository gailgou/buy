let currentUser = null;
let currentProduct = null;
let pendingOrder = null;
let cartData = { inStock: [], outOfStock: [], total: 0 };
let selectedInStockItems = new Set();
let selectedOutOfStockItems = new Set();
let pendingCartCheckout = { itemIds: [], totalPrice: 0, details: [] };
let currentCartTab = 'inStock';

document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    loadProducts();
    loadCart();
    setupEventListeners();
});

function setupEventListeners() {
    document.getElementById('login-form').addEventListener('submit', handleLogin);
    document.getElementById('register-form').addEventListener('submit', handleRegister);
    document.getElementById('recharge-form').addEventListener('submit', handleRecharge);
    document.getElementById('add-product-form').addEventListener('submit', handleAddProduct);
    document.getElementById('add-points-product-form').addEventListener('submit', handleAddPointsProduct);
}

async function checkAuth() {
    try {
        const response = await fetch('/api/user');
        if (response.ok) {
            const user = await response.json();
            setLoggedInUser(user);
        } else {
            setGuestMode();
        }
    } catch (error) {
        setGuestMode();
    }
}

function setGuestMode() {
    currentUser = null;
    document.getElementById('user-menu').style.display = 'flex';
    document.getElementById('logged-in-menu').style.display = 'none';
    document.getElementById('guest-notice').style.display = 'block';
}

async function setLoggedInUser(user) {
    currentUser = user;
    document.getElementById('user-menu').style.display = 'none';
    document.getElementById('logged-in-menu').style.display = 'flex';
    document.getElementById('guest-notice').style.display = 'none';
    document.getElementById('username-display').textContent = user.username;
    document.getElementById('balance-display').textContent = user.balance.toFixed(2);
    
    try {
        const pointsResponse = await fetch('/api/points/account');
        if (pointsResponse.ok) {
            const pointsAccount = await pointsResponse.json();
            document.getElementById('points-badge').style.display = 'inline-block';
            document.getElementById('points-display').textContent = pointsAccount.available_points;
        }
    } catch (error) {
        console.error('Load points error:', error);
    }
    
    if (user.is_admin) {
        document.getElementById('admin-btn').style.display = 'inline-block';
    } else {
        document.getElementById('admin-btn').style.display = 'none';
    }
}

function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
    document.getElementById(`${page}-page`).style.display = 'block';
    
    if (page === 'shop') {
        loadProducts();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        loadAdminProducts();
    }
}

function showModal(modal) {
    document.getElementById(`${modal}-modal`).style.display = 'flex';
}

function hideModal(modal) {
    document.getElementById(`${modal}-modal`).style.display = 'none';
    clearErrors();
}

function clearErrors() {
    document.querySelectorAll('.error-msg').forEach(el => {
        el.style.display = 'none';
        el.textContent = '';
    });
}

function togglePointsShopConfig() {
    const checkbox = document.getElementById('sync-to-points-shop');
    const config = document.getElementById('points-shop-config');
    if (checkbox.checked) {
        config.style.display = 'block';
    } else {
        config.style.display = 'none';
    }
}

function showError(elementId, message) {
    const el = document.getElementById(elementId);
    el.textContent = message;
    el.style.display = 'block';
}

function showToast(message, options = {}) {
    const toast = document.getElementById('toast');
    
    if (options.action && options.actionText) {
        toast.innerHTML = `
            <span>${message}</span>
            <span class="toast-action" onclick="${options.action}">${options.actionText}</span>
        `;
    } else {
        toast.textContent = message;
    }
    
    toast.style.display = 'block';
    
    if (toast.timeoutId) {
        clearTimeout(toast.timeoutId);
    }
    
    toast.timeoutId = setTimeout(() => {
        toast.style.display = 'none';
        toast.innerHTML = '';
    }, 3000);
}

function previewImage(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function(e) {
            document.getElementById('preview-img').src = e.target.result;
            document.getElementById('image-preview').style.display = 'block';
            document.getElementById('product-image-url').value = '';
        };
        reader.readAsDataURL(input.files[0]);
    }
}

function clearPreview() {
    document.getElementById('product-image-file').value = '';
    document.getElementById('preview-img').src = '';
    document.getElementById('image-preview').style.display = 'none';
}

async function handleLogin(e) {
    e.preventDefault();
    const username = document.getElementById('login-username').value;
    const password = document.getElementById('login-password').value;
    
    try {
        const response = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('login');
            setLoggedInUser(data.user);
            await mergeCartAfterLogin();
            showToast('登录成功！');
        } else {
            showError('login-error', data.error);
        }
    } catch (error) {
        showError('login-error', '登录失败，请重试');
    }
}

async function handleRegister(e) {
    e.preventDefault();
    const username = document.getElementById('register-username').value;
    const password = document.getElementById('register-password').value;
    const confirm = document.getElementById('register-confirm').value;
    
    if (password !== confirm) {
        showError('register-error', '两次输入的密码不一致');
        return;
    }
    
    try {
        const response = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('register');
            showToast('注册成功！请登录');
            showModal('login');
        } else {
            showError('register-error', data.error);
        }
    } catch (error) {
        showError('register-error', '注册失败，请重试');
    }
}

async function logout() {
    try {
        await fetch('/api/logout', { method: 'POST' });
    } catch (error) {
        console.error('Logout error:', error);
    }
    setGuestMode();
    showPage('shop');
    showToast('已退出登录');
}

async function handleRecharge(e) {
    e.preventDefault();
    const amount = parseFloat(document.getElementById('recharge-amount').value);
    
    if (!amount || amount <= 0) {
        showError('recharge-error', '请输入有效的充值金额');
        return;
    }
    
    try {
        const response = await fetch('/api/recharge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('recharge');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            showToast(`充值成功！已充值 ¥${amount.toFixed(2)}`);
        } else {
            showError('recharge-error', data.error);
        }
    } catch (error) {
        showError('recharge-error', '充值失败，请重试');
    }
}

function setRechargeAmount(amount) {
    document.getElementById('recharge-amount').value = amount;
}

async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        const products = await response.json();
        renderProducts(products, 'products-grid', false);
    } catch (error) {
        console.error('Load products error:', error);
    }
}

async function loadAdminProducts() {
    try {
        const response = await fetch('/api/products');
        const products = await response.json();
        renderProducts(products, 'admin-products-grid', true);
    } catch (error) {
        console.error('Load admin products error:', error);
    }
}

function renderProducts(products, containerId, isAdmin) {
    const container = document.getElementById(containerId);
    
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📦</div>
                <p>暂无商品</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = products.map(product => `
        <div class="product-card" onclick="${isAdmin ? '' : `viewProduct(${product.id})`}">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                 alt="${product.name}" class="product-image">
            <div class="product-content">
                <h4 class="product-name">${product.name}</h4>
                <p class="product-price">¥${product.price.toFixed(2)}</p>
                <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                    库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                </p>
                ${isAdmin ? `
                    <div class="admin-card-actions">
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); editProduct(${product.id})">编辑</button>
                        <button class="btn btn-danger" onclick="event.stopPropagation(); deleteProduct(${product.id})">删除</button>
                    </div>
                ` : `
                    <button class="btn btn-primary btn-block" onclick="event.stopPropagation(); viewProduct(${product.id})">查看详情</button>
                `}
            </div>
        </div>
    `).join('');
}

async function viewProduct(productId) {
    try {
        const response = await fetch(`/api/products/${productId}`);
        const product = await response.json();
        
        currentProduct = product;
        
        document.getElementById('detail-image').src = product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 300%22><rect fill=%22%23f0f0f0%22 width=%22300%22 height=%22300%22/><text x=%22150%22 y=%22160%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2220%22>暂无图片</text></svg>';
        document.getElementById('detail-name').textContent = product.name;
        document.getElementById('detail-price').textContent = product.price.toFixed(2);
        document.getElementById('detail-stock').textContent = product.stock;
        document.getElementById('detail-description').textContent = product.description || '暂无描述';
        document.getElementById('purchase-quantity').value = 1;
        document.getElementById('purchase-quantity').max = product.stock;
        
        updateTotalPrice();
        
        const purchaseSection = document.getElementById('purchase-section');
        const loginHint = document.getElementById('login-hint');
        
        if (currentUser) {
            purchaseSection.style.display = 'block';
            loginHint.style.display = 'none';
        } else {
            purchaseSection.style.display = 'block';
            loginHint.style.display = 'block';
        }
        
        showModal('product');
    } catch (error) {
        showToast('加载商品详情失败');
    }
}

function changeQuantity(delta) {
    const input = document.getElementById('purchase-quantity');
    let value = parseInt(input.value) + delta;
    const max = currentProduct ? currentProduct.stock : 999;
    value = Math.max(1, Math.min(value, max));
    input.value = value;
    updateTotalPrice();
}

function updateTotalPrice() {
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    const price = currentProduct ? currentProduct.price : 0;
    const total = price * quantity;
    document.getElementById('total-price').textContent = total.toFixed(2);
}

async function createOrder() {
    if (!currentUser) {
        showToast('请先登录');
        hideModal('product');
        showModal('login');
        return;
    }
    
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    
    if (currentProduct.stock < quantity) {
        showToast('库存不足');
        return;
    }
    
    try {
        const response = await fetch('/api/orders/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                product_id: currentProduct.id,
                quantity: quantity
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            pendingOrder = data.order;
            hideModal('product');
            showCheckoutModal();
        } else {
            showToast(data.error || '创建订单失败');
        }
    } catch (error) {
        showToast('创建订单失败，请重试');
    }
}

function showCheckoutModal() {
    if (!pendingOrder) return;
    
    document.getElementById('checkout-image').src = currentProduct.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>';
    document.getElementById('checkout-name').textContent = currentProduct.name;
    document.getElementById('checkout-price').textContent = currentProduct.price.toFixed(2);
    document.getElementById('checkout-quantity').textContent = pendingOrder.quantity;
    document.getElementById('checkout-total').textContent = pendingOrder.total_price.toFixed(2);
    document.getElementById('checkout-balance').textContent = currentUser.balance.toFixed(2);
    
    const balanceRow = document.getElementById('balance-row');
    const payBtn = document.getElementById('pay-btn');
    const rechargeBtn = document.getElementById('recharge-btn');
    
    if (currentUser.balance >= pendingOrder.total_price) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = pendingOrder.total_price - currentUser.balance;
        document.getElementById('checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }
    
    showModal('checkout');
}

async function payOrder() {
    if (!pendingOrder) return;
    
    try {
        const response = await fetch(`/api/orders/${pendingOrder.id}/pay`, {
            method: 'POST'
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            if (data.available_points !== undefined) {
                document.getElementById('points-display').textContent = data.available_points;
            }
            loadProducts();
            loadOrders();
            pendingOrder = null;
            let toastMessage = `付款成功！订单号: ${data.order_id}`;
            if (data.points_earned && data.points_earned > 0) {
                toastMessage += `，获得积分: ${data.points_earned}`;
            }
            showToast(toastMessage);
        } else {
            if (data.error === '余额不足') {
                showToast(`余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
                if (currentUser.balance < pendingOrder.total_price) {
                    const diff = pendingOrder.total_price - currentUser.balance;
                    document.getElementById('checkout-diff').textContent = diff.toFixed(2);
                    document.getElementById('balance-row').style.display = 'flex';
                    document.getElementById('pay-btn').style.display = 'none';
                    document.getElementById('recharge-btn').style.display = 'inline-block';
                }
            } else {
                showToast(data.error || '付款失败');
            }
        }
    } catch (error) {
        showToast('付款失败，请重试');
    }
}

async function payExistingOrder(orderId) {
    try {
        const order = await getQuery('SELECT o.*, p.name, p.price, p.image FROM orders o JOIN products p ON o.product_id = p.id WHERE o.id = ?', [orderId]);
        
        if (!order) {
            showToast('订单不存在');
            return;
        }
        
        pendingOrder = order;
        currentProduct = {
            id: order.product_id,
            name: order.name,
            price: order.price,
            image: order.image
        };
        
        showCheckoutModal();
    } catch (error) {
        showToast('获取订单信息失败');
    }
}

async function loadOrders() {
    try {
        const response = await fetch('/api/orders');
        const orders = await response.json();
        renderOrders(orders);
    } catch (error) {
        console.error('Load orders error:', error);
    }
}

function renderOrders(orders) {
    const container = document.getElementById('orders-container');
    
    if (orders.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📋</div>
                <p>暂无订单</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = orders.map(order => `
        <div class="order-card">
            <img src="${order.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                 alt="${order.product_name}" class="order-image">
            <div class="order-info">
                <h4>${order.product_name}</h4>
                <p>订单号: #${order.id}</p>
                <p>数量: ${order.quantity} 件</p>
                <p>下单时间: ${new Date(order.created_at).toLocaleString('zh-CN')}</p>
            </div>
            <span class="order-status status-${order.status}">${order.status === 'paid' ? '已付款' : '未付款'}</span>
            <span class="order-total">¥${order.total_price.toFixed(2)}</span>
            ${order.status === 'unpaid' ? `
                <div class="order-actions">
                    <button class="btn btn-primary" onclick="payOrderFromList(${order.id}, ${order.product_id}, '${order.product_name.replace(/'/g, "\\'")}', ${order.product_price}, ${order.quantity}, ${order.total_price})">去付款</button>
                </div>
            ` : ''}
        </div>
    `).join('');
}

async function payOrderFromList(orderId, productId, productName, productPrice, quantity, totalPrice) {
    if (!currentUser) {
        showToast('请先登录');
        return;
    }
    
    const response = await fetch('/api/user');
    if (response.ok) {
        const user = await response.json();
        currentUser = user;
        document.getElementById('balance-display').textContent = user.balance.toFixed(2);
    }
    
    pendingOrder = {
        id: orderId,
        quantity: quantity,
        total_price: totalPrice
    };
    
    currentProduct = {
        id: productId,
        name: productName,
        price: productPrice,
        image: null
    };
    
    showCheckoutModal();
}

function editProduct(productId) {
    clearPreview();
    fetch(`/api/products/${productId}`)
        .then(response => response.json())
        .then(product => {
            document.getElementById('edit-product-id').value = product.id;
            document.getElementById('product-name').value = product.name;
            document.getElementById('product-image-url').value = product.image || '';
            document.getElementById('product-stock').value = product.stock;
            document.getElementById('product-price').value = product.price;
            document.getElementById('product-description').value = product.description || '';
            document.getElementById('add-product-title').textContent = '编辑商品';
            
            fetch(`/api/point-products/${productId}`)
                .then(response => response.json())
                .then(pointProduct => {
                    document.getElementById('sync-to-points-shop').checked = true;
                    document.getElementById('points-exchange-points').value = pointProduct.required_points;
                    document.getElementById('points-exchange-limit').value = pointProduct.max_purchase_limit;
                    document.getElementById('points-shop-config').style.display = 'block';
                })
                .catch(() => {
                    document.getElementById('sync-to-points-shop').checked = false;
                    document.getElementById('points-exchange-points').value = '';
                    document.getElementById('points-exchange-limit').value = '';
                    document.getElementById('points-shop-config').style.display = 'none';
                });
            
            showModal('add-product');
        })
        .catch(() => showToast('加载商品信息失败'));
}

function clearProductForm() {
    document.getElementById('edit-product-id').value = '';
    document.getElementById('product-name').value = '';
    document.getElementById('product-image-url').value = '';
    document.getElementById('product-stock').value = '';
    document.getElementById('product-price').value = '';
    document.getElementById('product-description').value = '';
    document.getElementById('sync-to-points-shop').checked = false;
    document.getElementById('points-exchange-points').value = '';
    document.getElementById('points-exchange-limit').value = '';
    document.getElementById('points-shop-config').style.display = 'none';
    document.getElementById('add-product-title').textContent = '上架新商品';
    clearPreview();
}

async function handleAddProduct(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-product-id').value;
    const formData = new FormData();
    
    formData.append('name', document.getElementById('product-name').value);
    formData.append('stock', document.getElementById('product-stock').value || 0);
    formData.append('price', document.getElementById('product-price').value);
    formData.append('description', document.getElementById('product-description').value || '');
    
    const imageFile = document.getElementById('product-image-file').files[0];
    const imageUrl = document.getElementById('product-image-url').value;
    
    if (imageFile) {
        formData.append('image', imageFile);
    } else if (imageUrl) {
        formData.append('image_url', imageUrl);
    }
    
    const syncToPointsShop = document.getElementById('sync-to-points-shop').checked;
    let pointsProductData = null;
    
    if (syncToPointsShop) {
        const pointsRequired = parseInt(document.getElementById('points-exchange-points').value) || 0;
        const purchaseLimit = parseInt(document.getElementById('points-exchange-limit').value) || 0;
        
        if (pointsRequired <= 0) {
            showError('product-error', '请输入有效的所需积分');
            return;
        }
        
        pointsProductData = {
            required_points: pointsRequired,
            max_purchase_limit: purchaseLimit
        };
    }
    
    try {
        let response;
        let productId;
        
        if (editId) {
            response = await fetch(`/api/products/${editId}`, {
                method: 'PUT',
                body: formData
            });
            productId = editId;
        } else {
            response = await fetch('/api/products', {
                method: 'POST',
                body: formData
            });
        }
        
        const data = await response.json();
        
        if (response.ok) {
            if (!editId) {
                productId = data.id;
            }
            
            if (syncToPointsShop && productId) {
                try {
                    const pointsUrl = `/api/point-products/product/${productId}`;
                    const pointsMethod = editId ? 'PUT' : 'POST';
                    
                    await fetch(pointsUrl, {
                        method: pointsMethod,
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(pointsProductData)
                    });
                } catch (err) {
                    console.error('同步积分商品失败:', err);
                }
            } else if (editId && !syncToPointsShop) {
                try {
                    await fetch(`/api/point-products/product/${productId}`, {
                        method: 'DELETE'
                    });
                } catch (err) {
                    console.error('移除积分商品失败:', err);
                }
            }
            
            hideModal('add-product');
            clearProductForm();
            loadAdminProducts();
            loadProducts();
            loadPointsProductsForAdmin();
            showToast(editId ? '商品更新成功！' : '商品上架成功！');
        } else {
            showError('product-error', data.error);
        }
    } catch (error) {
        showError('product-error', '操作失败，请重试');
    }
}

async function deleteProduct(productId) {
    if (!confirm('确定要删除这个商品吗？')) return;
    
    try {
        const response = await fetch(`/api/products/${productId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadAdminProducts();
            loadProducts();
            showToast('商品已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function loadCart() {
    try {
        const response = await fetch('/api/cart');
        if (response.ok) {
            cartData = await response.json();
            updateCartCount();
            renderCart();
        }
    } catch (error) {
        console.error('Load cart error:', error);
    }
}

function updateCartCount() {
    const count = cartData.total || 0;
    const cartBadge = document.getElementById('cart-count');
    if (cartBadge) {
        cartBadge.textContent = count;
        cartBadge.style.display = count > 0 ? 'inline-block' : 'none';
    }
}

function renderCart() {
    const instockContainer = document.getElementById('instock-items');
    const outstockContainer = document.getElementById('outstock-items');
    const cartEmpty = document.getElementById('cart-empty');
    const cartFooter = document.getElementById('cart-footer');

    const instockCount = cartData.inStock ? cartData.inStock.length : 0;
    const outstockCount = cartData.outOfStock ? cartData.outOfStock.length : 0;

    document.getElementById('instock-count').textContent = instockCount;
    document.getElementById('outstock-count').textContent = outstockCount;

    if (instockCount === 0 && outstockCount === 0) {
        cartEmpty.style.display = 'block';
        cartFooter.style.display = 'none';
        instockContainer.innerHTML = '';
        outstockContainer.innerHTML = '';
        return;
    }

    cartEmpty.style.display = 'none';
    cartFooter.style.display = 'flex';

    if (instockCount > 0) {
        instockContainer.innerHTML = cartData.inStock.map(item => `
            <div class="cart-item" data-id="${item.id}" data-type="instock">
                <label class="checkbox-label cart-item-checkbox">
                    <input type="checkbox" class="cart-item-select" data-id="${item.id}" onchange="toggleCartItemSelection(${item.id}, 'instock')" ${selectedInStockItems.has(item.id) ? 'checked' : ''}>
                </label>
                <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${item.name}" class="cart-item-image">
                <div class="cart-item-info">
                    <h4 class="cart-item-name" onclick="viewProduct(${item.product_id})">${item.name}</h4>
                    <p class="cart-item-price">¥${item.price.toFixed(2)}</p>
                    <div class="cart-item-quantity">
                        <button class="qty-btn" onclick="updateCartQuantity(${item.id}, ${item.quantity - 1}, ${item.stock})">-</button>
                        <input type="number" class="qty-input" value="${item.quantity}" min="1" max="${item.stock}" 
                               onchange="updateCartQuantity(${item.id}, parseInt(this.value), ${item.stock})">
                        <button class="qty-btn" onclick="updateCartQuantity(${item.id}, ${item.quantity + 1}, ${item.stock})">+</button>
                    </div>
                </div>
                <div class="cart-item-actions">
                    <p class="cart-item-subtotal">¥${(item.price * item.quantity).toFixed(2)}</p>
                    <button class="btn btn-danger btn-small" onclick="removeFromCart(${item.id}, 'instock')">删除</button>
                </div>
            </div>
        `).join('');
    } else {
        instockContainer.innerHTML = '<p class="empty-cart-notice">暂无有货商品</p>';
    }

    if (outstockCount > 0) {
        outstockContainer.innerHTML = cartData.outOfStock.map(item => `
            <div class="cart-item out-of-stock" data-id="${item.id}" data-type="outstock">
                <label class="checkbox-label cart-item-checkbox">
                    <input type="checkbox" class="cart-item-select" data-id="${item.id}" onchange="toggleCartItemSelection(${item.id}, 'outstock')" ${selectedOutOfStockItems.has(item.id) ? 'checked' : ''}>
                </label>
                <div class="out-of-stock-badge">无货</div>
                <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" 
                     alt="${item.name}" class="cart-item-image">
                <div class="cart-item-info">
                    <h4 class="cart-item-name" onclick="viewProduct(${item.product_id})">${item.name}</h4>
                    <p class="cart-item-price">¥${item.price.toFixed(2)}</p>
                    <p class="out-of-stock-text">商品已无货，请删除或等待补货</p>
                </div>
                <div class="cart-item-actions">
                    <button class="btn btn-danger btn-small" onclick="removeFromCart(${item.id}, 'outstock')">删除</button>
                </div>
            </div>
        `).join('');
    } else {
        outstockContainer.innerHTML = '<p class="empty-cart-notice">暂无无货商品</p>';
    }

    updateCartSelectionSummary();
}

function switchCartTab(tab) {
    currentCartTab = tab;
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    event.target.classList.add('active');

    document.getElementById('cart-instock').style.display = tab === 'inStock' ? 'block' : 'none';
    document.getElementById('cart-outstock').style.display = tab === 'outOfStock' ? 'block' : 'none';
    
    updateCartSelectionSummary();
}

function toggleCartItemSelection(itemId, type) {
    if (type === 'instock') {
        if (selectedInStockItems.has(itemId)) {
            selectedInStockItems.delete(itemId);
        } else {
            selectedInStockItems.add(itemId);
        }
    } else {
        if (selectedOutOfStockItems.has(itemId)) {
            selectedOutOfStockItems.delete(itemId);
        } else {
            selectedOutOfStockItems.add(itemId);
        }
    }
    updateCartSelectionSummary();
}

function toggleSelectAllCart() {
    const selectAll = document.getElementById('select-all-cart').checked;
    
    if (currentCartTab === 'inStock') {
        const itemIds = cartData.inStock ? cartData.inStock.map(item => item.id) : [];
        if (selectAll) {
            itemIds.forEach(id => selectedInStockItems.add(id));
        } else {
            itemIds.forEach(id => selectedInStockItems.delete(id));
        }
    } else {
        const itemIds = cartData.outOfStock ? cartData.outOfStock.map(item => item.id) : [];
        if (selectAll) {
            itemIds.forEach(id => selectedOutOfStockItems.add(id));
        } else {
            itemIds.forEach(id => selectedOutOfStockItems.delete(id));
        }
    }
    
    renderCart();
}

function updateCartSelectionSummary() {
    const inStockItems = cartData.inStock || [];
    const outOfStockItems = cartData.outOfStock || [];
    
    let totalCount = 0;
    let totalPrice = 0;
    
    if (currentCartTab === 'inStock') {
        inStockItems.forEach(item => {
            if (selectedInStockItems.has(item.id)) {
                totalCount += item.quantity;
                totalPrice += item.price * item.quantity;
            }
        });
    } else {
        outOfStockItems.forEach(item => {
            if (selectedOutOfStockItems.has(item.id)) {
                totalCount += item.quantity;
            }
        });
    }

    document.getElementById('selected-count').textContent = totalCount;
    document.getElementById('cart-total-price').textContent = currentCartTab === 'inStock' ? totalPrice.toFixed(2) : '-';

    const selectAllCheckbox = document.getElementById('select-all-cart');
    const checkoutBtn = document.getElementById('cart-checkout-btn');
    
    if (currentCartTab === 'inStock') {
        const allInStockSelected = inStockItems.length > 0 && inStockItems.every(item => selectedInStockItems.has(item.id));
        selectAllCheckbox.checked = allInStockSelected;
        selectAllCheckbox.disabled = false;
        
        if (selectedInStockItems.size > 0) {
            checkoutBtn.disabled = false;
            checkoutBtn.style.opacity = '1';
        } else {
            checkoutBtn.disabled = true;
            checkoutBtn.style.opacity = '0.5';
        }
    } else {
        const allOutOfStockSelected = outOfStockItems.length > 0 && outOfStockItems.every(item => selectedOutOfStockItems.has(item.id));
        selectAllCheckbox.checked = allOutOfStockSelected;
        selectAllCheckbox.disabled = false;
        
        checkoutBtn.disabled = true;
        checkoutBtn.style.opacity = '0.5';
    }
}

async function addToCart(productId, quantity = 1) {
    try {
        const response = await fetch('/api/cart/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_id: productId, quantity: quantity })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            await loadCart();
            return { success: true };
        } else {
            return { success: false, error: data.error };
        }
    } catch (error) {
        return { success: false, error: '添加失败，请重试' };
    }
}

async function addToCartFromDetail() {
    if (!currentProduct) return;
    
    const quantity = parseInt(document.getElementById('purchase-quantity').value) || 1;
    const result = await addToCart(currentProduct.id, quantity);
    
    if (result.success) {
        showToast('已加入购物车', {
            action: "hideModal('product'); showPage('cart')",
            actionText: '去购物车'
        });
    } else {
        showToast(result.error);
    }
}

async function updateCartQuantity(itemId, quantity, maxStock) {
    if (quantity < 1) quantity = 1;
    if (quantity > maxStock) quantity = maxStock;

    try {
        const response = await fetch(`/api/cart/update/${itemId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ quantity: quantity })
        });
        
        if (response.ok) {
            await loadCart();
        } else {
            const data = await response.json();
            showToast(data.error || '更新失败');
        }
    } catch (error) {
        showToast('更新失败，请重试');
    }
}

async function removeFromCart(itemId, type) {
    if (!confirm('确定要删除这个商品吗？')) return;
    
    try {
        const response = await fetch(`/api/cart/remove/${itemId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            if (type === 'instock') {
                selectedInStockItems.delete(itemId);
            } else {
                selectedOutOfStockItems.delete(itemId);
            }
            await loadCart();
            showToast('已从购物车删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function clearSelectedCart() {
    let currentSelectedItems;
    if (currentCartTab === 'inStock') {
        currentSelectedItems = selectedInStockItems;
    } else {
        currentSelectedItems = selectedOutOfStockItems;
    }
    
    if (currentSelectedItems.size === 0) {
        showToast('请先选择要删除的商品');
        return;
    }
    
    if (!confirm(`确定要删除选中的 ${currentSelectedItems.size} 个商品吗？`)) return;
    
    try {
        for (const itemId of currentSelectedItems) {
            await fetch(`/api/cart/remove/${itemId}`, { method: 'DELETE' });
        }
        currentSelectedItems.clear();
        await loadCart();
        showToast('已删除选中商品');
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

async function clearAllCart() {
    if (!confirm('确定要清空购物车吗？')) return;
    
    try {
        const response = await fetch('/api/cart/clear', { method: 'DELETE' });
        
        if (response.ok) {
            selectedInStockItems.clear();
            selectedOutOfStockItems.clear();
            await loadCart();
            showToast('购物车已清空');
        } else {
            const data = await response.json();
            showToast(data.error || '清空失败');
        }
    } catch (error) {
        showToast('清空失败，请重试');
    }
}

async function mergeCartAfterLogin() {
    try {
        const response = await fetch('/api/cart/merge', { method: 'POST' });
        if (response.ok) {
            const data = await response.json();
            if (data.merged > 0) {
                showToast(`已合并 ${data.merged} 个商品到购物车`);
            }
            await loadCart();
        }
    } catch (error) {
        console.error('Merge cart error:', error);
    }
}

async function checkoutCart() {
    if (!currentUser) {
        showToast('请先登录');
        showModal('login');
        return;
    }

    if (selectedInStockItems.size === 0) {
        showToast('请先选择要结算的商品');
        return;
    }

    const inStockItems = cartData.inStock || [];
    const selectedInStock = inStockItems.filter(item => selectedInStockItems.has(item.id));
    
    if (selectedInStock.length === 0) {
        showToast('请选择有货的商品进行结算');
        return;
    }

    let totalPrice = 0;
    const itemIds = [];
    const details = [];

    selectedInStock.forEach(item => {
        const itemTotal = item.price * item.quantity;
        totalPrice += itemTotal;
        itemIds.push(item.id);
        details.push({
            name: item.name,
            image: item.image,
            price: item.price,
            quantity: item.quantity,
            total: itemTotal
        });
    });

    pendingCartCheckout = { itemIds, totalPrice, details };

    document.getElementById('cart-checkout-items').innerHTML = details.map(item => `
        <div class="checkout-item">
            <img src="${item.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><rect fill=%22%23f0f0f0%22 width=%2280%22 height=%2280%22/></svg>'}" alt="${item.name}">
            <div class="checkout-info">
                <h4>${item.name}</h4>
                <p>单价: ¥${item.price.toFixed(2)}</p>
                <p>数量: ${item.quantity} 件</p>
                <p style="font-weight: 600; color: #e74c3c;">小计: ¥${item.total.toFixed(2)}</p>
            </div>
        </div>
    `).join('');

    document.getElementById('cart-checkout-total').textContent = totalPrice.toFixed(2);
    document.getElementById('cart-checkout-balance').textContent = currentUser.balance.toFixed(2);

    const balanceRow = document.getElementById('cart-balance-row');
    const payBtn = document.getElementById('cart-pay-btn');
    const rechargeBtn = document.getElementById('cart-recharge-btn');

    if (currentUser.balance >= totalPrice) {
        balanceRow.style.display = 'none';
        payBtn.style.display = 'inline-block';
        rechargeBtn.style.display = 'none';
    } else {
        const diff = totalPrice - currentUser.balance;
        document.getElementById('cart-checkout-diff').textContent = diff.toFixed(2);
        balanceRow.style.display = 'flex';
        payBtn.style.display = 'none';
        rechargeBtn.style.display = 'inline-block';
    }

    showModal('cart-checkout');
}

async function payCartCheckout() {
    if (!pendingCartCheckout.itemIds || pendingCartCheckout.itemIds.length === 0) {
        showToast('结算数据异常');
        return;
    }

    try {
        const response = await fetch('/api/cart/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item_ids: pendingCartCheckout.itemIds })
        });

        const data = await response.json();

        if (response.ok) {
            hideModal('cart-checkout');
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            if (data.available_points !== undefined) {
                document.getElementById('points-display').textContent = data.available_points;
            }
            selectedCartItems.clear();
            await loadCart();
            let toastMessage = `付款成功！订单号: ${data.order_ids.join(', ')}`;
            if (data.points_earned && data.points_earned > 0) {
                toastMessage += `，获得积分: ${data.points_earned}`;
            }
            showToast(toastMessage);
        } else {
            if (data.error === '余额不足') {
                showToast(`余额不足！需要 ¥${data.required.toFixed(2)}，当前 ¥${data.current.toFixed(2)}`);
            } else {
                showToast(data.error || '付款失败');
            }
        }
    } catch (error) {
        showToast('付款失败，请重试');
    }
}

function renderProducts(products, containerId, isAdmin) {
    const container = document.getElementById(containerId);
    
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📦</div>
                <p>暂无商品</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = products.map(product => `
        <div class="product-card" onclick="${isAdmin ? '' : `viewProduct(${product.id})`}">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                 alt="${product.name}" class="product-image">
            <div class="product-content">
                <h4 class="product-name">${product.name}</h4>
                <p class="product-price">¥${product.price.toFixed(2)}</p>
                <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                    库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                </p>
                ${isAdmin ? `
                    <div class="admin-card-actions">
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); editProduct(${product.id})">编辑</button>
                        <button class="btn btn-danger" onclick="event.stopPropagation(); deleteProduct(${product.id})">删除</button>
                    </div>
                ` : `
                    <div class="product-actions">
                        <button class="btn btn-secondary" onclick="event.stopPropagation(); quickAddToCart(${product.id})">加入购物车</button>
                        <button class="btn btn-primary" onclick="event.stopPropagation(); viewProduct(${product.id})">查看详情</button>
                    </div>
                `}
            </div>
        </div>
    `).join('');
}

async function quickAddToCart(productId) {
    const result = await addToCart(productId, 1);
    
    if (result.success) {
        showToast('已加入购物车', {
            action: "showPage('cart')",
            actionText: '去购物车'
        });
    } else {
        showToast(result.error);
    }
}

function showPage(page) {
    document.querySelectorAll('.page').forEach(p => p.style.display = 'none');
    const pageElement = document.getElementById(`${page}-page`);
    if (pageElement) {
        pageElement.style.display = 'block';
    }
    
    if (page === 'shop') {
        loadProducts();
    } else if (page === 'orders') {
        loadOrders();
    } else if (page === 'admin') {
        switchAdminTab('products');
        loadAdminProducts();
    } else if (page === 'cart') {
        loadCart();
    } else if (page === 'points-shop') {
        loadPointsProducts();
        updatePointsDisplay();
    } else if (page === 'points-history') {
        loadPointsHistory();
        loadExchangeRecords();
    }
}

let currentPointProduct = null;
let currentHistoryTab = 'transactions';
let currentAdminTab = 'products';
let selectedCartItems = new Set();

async function updatePointsDisplay() {
    if (!currentUser) return;
    
    try {
        const response = await fetch('/api/points/account');
        if (response.ok) {
            const account = await response.json();
            document.getElementById('points-display').textContent = account.available_points;
            document.getElementById('my-points-display').textContent = account.available_points;
        }
    } catch (error) {
        console.error('Update points display error:', error);
    }
}

async function loadPointsProducts() {
    try {
        const response = await fetch('/api/point-products');
        const products = await response.json();
        renderPointsProducts(products);
    } catch (error) {
        console.error('Load points products error:', error);
    }
}

function renderPointsProducts(products) {
    const container = document.getElementById('points-products-grid');
    
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎁</div>
                <p>积分商城暂无商品</p>
                <p style="font-size: 13px; color: #999;">快去消费获取积分吧！</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = products.map(product => {
        const isPointsOnly = product.required_cash <= 0;
        const exchangeMode = isPointsOnly ? '纯积分' : '积分+现金';
        const pointsValue = (product.required_points * 0.1).toFixed(2);
        
        return `
            <div class="product-card points-product-card">
                <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22><rect fill=%22%23f0f0f0%22 width=%22200%22 height=%22200%22/><text x=%22100%22 y=%22110%22 text-anchor=%22middle%22 fill=%22%23999%22>暂无图片</text></svg>'}" 
                     alt="${product.name}" class="product-image">
                <div class="product-content">
                    <h4 class="product-name">${product.name}</h4>
                    <div class="points-price-info">
                        <span class="points-required">
                            <span class="points-icon">⭐</span>
                            ${product.required_points} 积分
                        </span>
                        ${!isPointsOnly ? `
                            <span class="cash-required">
                                + ¥${product.required_cash.toFixed(2)}
                            </span>
                        ` : ''}
                    </div>
                    <p class="exchange-mode-badge">${exchangeMode}</p>
                    <p class="product-stock ${product.stock <= 10 ? 'low' : ''}">
                        库存: ${product.stock} 件${product.stock <= 10 ? ' (库存紧张)' : ''}
                    </p>
                    ${product.max_purchase_limit > 0 ? `
                        <p class="purchase-limit">每人限购 ${product.max_purchase_limit} 件</p>
                    ` : ''}
                    <div class="points-product-actions">
                        <button class="btn btn-primary btn-block" onclick="startExchange(${product.id})">立即兑换</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

async function startExchange(pointProductId) {
    if (!currentUser) {
        showToast('请先登录');
        showModal('login');
        return;
    }
    
    try {
        const products = await fetch('/api/point-products').then(r => r.json());
        const product = products.find(p => p.id === pointProductId);
        
        if (!product) {
            showToast('积分商品不存在');
            return;
        }
        
        if (product.stock <= 0) {
            showToast('库存不足');
            return;
        }
        
        currentPointProduct = product;
        
        document.getElementById('exchange-product-image').src = product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 300 300%22><rect fill=%22%23f0f0f0%22 width=%22300%22 height=%22300%22/><text x=%22150%22 y=%22160%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2220%22>暂无图片</text></svg>';
        document.getElementById('exchange-product-name').textContent = product.name;
        document.getElementById('exchange-product-description').textContent = product.description || '暂无描述';
        
        document.getElementById('exchange-points-display').textContent = product.required_points;
        const totalValue = (product.required_points * 0.1);
        document.getElementById('exchange-total-value').textContent = `¥${totalValue.toFixed(2)}`;
        
        document.getElementById('exchange-quantity').value = 1;
        document.getElementById('exchange-quantity').max = product.stock;
        
        await updateExchangeSummary();
        
        showModal('points-exchange');
    } catch (error) {
        console.error('Start exchange error:', error);
        showToast('加载兑换信息失败');
    }
}

function changeExchangeQuantity(delta) {
    const input = document.getElementById('exchange-quantity');
    let value = parseInt(input.value) + delta;
    const max = currentPointProduct ? currentPointProduct.stock : 999;
    value = Math.max(1, Math.min(value, max));
    input.value = value;
    updateExchangeSummary();
}

async function updateExchangeSummary() {
    if (!currentPointProduct || !currentUser) return;
    
    const quantity = parseInt(document.getElementById('exchange-quantity').value) || 1;
    const totalPoints = currentPointProduct.required_points * quantity;
    const totalValue = totalPoints * 0.1;
    
    try {
        const response = await fetch('/api/points/account');
        if (response.ok) {
            const account = await response.json();
            const currentPoints = account.available_points;
            
            document.getElementById('current-points-display').textContent = currentPoints;
            document.getElementById('exchange-current-balance').textContent = `¥${currentUser.balance.toFixed(2)}`;
            
            const pointsShortageRow = document.getElementById('points-shortage-row');
            const cashNeededRow = document.getElementById('cash-needed-row');
            const pointsAfterRow = document.getElementById('points-after-row');
            const noticeEl = document.getElementById('exchange-notice');
            const confirmBtn = document.getElementById('exchange-confirm-btn');
            
            let canExchange = true;
            let noticeText = '';
            
            if (currentPoints >= totalPoints) {
                pointsShortageRow.style.display = 'none';
                cashNeededRow.style.display = 'none';
                pointsAfterRow.style.display = 'flex';
                document.getElementById('points-after-exchange').textContent = currentPoints - totalPoints;
                noticeText = '';
            } else {
                const pointsShortage = totalPoints - currentPoints;
                const cashNeeded = pointsShortage * 0.1;
                
                pointsShortageRow.style.display = 'flex';
                cashNeededRow.style.display = 'flex';
                pointsAfterRow.style.display = 'none';
                
                document.getElementById('points-shortage-display').textContent = pointsShortage;
                document.getElementById('cash-needed-display').textContent = `¥${cashNeeded.toFixed(2)}`;
                
                if (currentUser.balance < cashNeeded) {
                    canExchange = false;
                    noticeText = `积分不足且余额不足！需要积分: ${totalPoints}，当前积分: ${currentPoints}，需补充现金: ¥${cashNeeded.toFixed(2)}，当前余额: ¥${currentUser.balance.toFixed(2)}`;
                } else {
                    noticeText = `积分不足，将使用全部 ${currentPoints} 积分，并补充现金 ¥${cashNeeded.toFixed(2)}（1积分=0.1元）`;
                }
            }
            
            if (noticeText) {
                noticeEl.style.display = 'block';
                document.getElementById('exchange-notice-text').textContent = noticeText;
            } else {
                noticeEl.style.display = 'none';
            }
            
            confirmBtn.disabled = !canExchange;
            confirmBtn.style.opacity = canExchange ? '1' : '0.5';
        }
    } catch (error) {
        console.error('Update exchange summary error:', error);
    }
}

async function confirmExchange() {
    if (!currentPointProduct) return;
    
    const quantity = parseInt(document.getElementById('exchange-quantity').value) || 1;
    
    try {
        const response = await fetch('/api/point-exchange', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                point_product_id: currentPointProduct.id,
                quantity: quantity
            })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('points-exchange');
            
            currentUser.balance = data.new_balance;
            document.getElementById('balance-display').textContent = data.new_balance.toFixed(2);
            document.getElementById('points-display').textContent = data.available_points;
            
            document.getElementById('success-order-id').textContent = data.order_id;
            document.getElementById('success-points-used').textContent = data.points_used + ' 积分';
            
            const cashPaidEl = document.getElementById('success-cash-paid');
            if (data.cash_paid > 0) {
                cashPaidEl.style.display = 'block';
                document.getElementById('success-cash-amount').textContent = `¥${data.cash_paid.toFixed(2)}`;
            } else {
                cashPaidEl.style.display = 'none';
            }
            
            showModal('exchange-success');
            
            loadPointsProducts();
            loadOrders();
        } else {
            showError('exchange-error', data.error);
        }
    } catch (error) {
        console.error('Exchange error:', error);
        showError('exchange-error', '兑换失败，请重试');
    }
}

function switchAdminTab(tab) {
    currentAdminTab = tab;
    document.querySelectorAll('.admin-tabs .tab-btn').forEach(btn => btn.classList.remove('active'));
    
    const tabs = document.querySelectorAll('.admin-tabs .tab-btn');
    if (tab === 'products') {
        tabs[0].classList.add('active');
    } else {
        tabs[1].classList.add('active');
    }
    
    document.getElementById('admin-products-section').style.display = tab === 'products' ? 'block' : 'none';
    document.getElementById('admin-points-products-section').style.display = tab === 'points-products' ? 'block' : 'none';
    
    if (tab === 'points-products') {
        loadAdminPointsProducts();
    }
}

async function loadAdminPointsProducts() {
    try {
        const response = await fetch('/api/point-products/all');
        const products = await response.json();
        renderAdminPointsProducts(products);
    } catch (error) {
        console.error('Load admin points products error:', error);
    }
}

function renderAdminPointsProducts(products) {
    const container = document.getElementById('admin-points-products-grid');
    
    if (products.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎁</div>
                <p>暂无积分商品配置</p>
                <p style="font-size: 13px; color: #999;">点击上方按钮添加积分商品</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = products.map(product => `
        <div class="admin-points-card">
            <img src="${product.image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><rect fill=%22%23f0f0f0%22 width=%22100%22 height=%22100%22/></svg>'}" 
                 alt="${product.name}" class="admin-points-image">
            <div class="admin-points-info">
                <h4>${product.name}</h4>
                <div class="admin-points-details">
                    <span>所需积分: <strong>${product.required_points}</strong></span>
                    ${product.required_cash > 0 ? `<span>所需现金: <strong>¥${product.required_cash.toFixed(2)}</strong></span>` : ''}
                    ${product.max_purchase_limit > 0 ? `<span>限购: <strong>${product.max_purchase_limit}件</strong></span>` : '<span>限购: <strong>不限</strong></span>'}
                </div>
                <div class="admin-points-status">
                    <span class="status-badge ${product.is_active ? 'status-active' : 'status-inactive'}">
                        ${product.is_active ? '已上架' : '已下架'}
                    </span>
                </div>
            </div>
            <div class="admin-points-actions">
                <button class="btn btn-secondary btn-small" onclick="editPointsProduct(${product.id})">编辑</button>
                <button class="btn btn-${product.is_active ? 'warning' : 'success'} btn-small" onclick="togglePointsProductStatus(${product.id}, ${product.is_active})">
                    ${product.is_active ? '下架' : '上架'}
                </button>
                <button class="btn btn-danger btn-small" onclick="deletePointsProduct(${product.id})">删除</button>
            </div>
        </div>
    `).join('');
}

async function loadAvailableProductsForPoints() {
    try {
        const response = await fetch('/api/products/available-for-points');
        const products = await response.json();
        
        const select = document.getElementById('points-product-select');
        select.innerHTML = '<option value="">请选择要配置的商品</option>';
        
        products.forEach(product => {
            const option = document.createElement('option');
            option.value = product.id;
            option.textContent = `${product.name} (库存: ${product.stock}, 原价: ¥${product.price.toFixed(2)})`;
            select.appendChild(option);
        });
    } catch (error) {
        console.error('Load available products error:', error);
    }
}

function clearPointsProductForm() {
    document.getElementById('edit-points-product-id').value = '';
    document.getElementById('points-product-select').value = '';
    document.getElementById('points-required').value = '';
    document.getElementById('cash-required').value = '';
    document.getElementById('max-purchase-limit').value = '';
    document.getElementById('points-product-active').checked = true;
    document.getElementById('add-points-product-title').textContent = '添加积分商品';
    
    const select = document.getElementById('points-product-select');
    select.disabled = false;
}

async function handleAddPointsProduct(e) {
    e.preventDefault();
    
    const editId = document.getElementById('edit-points-product-id').value;
    const productId = document.getElementById('points-product-select').value;
    const requiredPoints = parseInt(document.getElementById('points-required').value) || 0;
    const requiredCash = parseFloat(document.getElementById('cash-required').value) || 0;
    const maxPurchaseLimit = parseInt(document.getElementById('max-purchase-limit').value) || 0;
    const isActive = document.getElementById('points-product-active').checked;
    
    if (!editId && !productId) {
        showError('points-product-error', '请选择商品');
        return;
    }
    
    if (requiredPoints < 0) {
        showError('points-product-error', '所需积分不能为负数');
        return;
    }
    
    try {
        let response;
        let url, method, body;
        
        if (editId) {
            url = `/api/point-products/${editId}`;
            method = 'PUT';
            body = JSON.stringify({
                required_points: requiredPoints,
                required_cash: requiredCash,
                max_purchase_limit: maxPurchaseLimit,
                is_active: isActive
            });
        } else {
            url = '/api/point-products';
            method = 'POST';
            body = JSON.stringify({
                product_id: productId,
                required_points: requiredPoints,
                required_cash: requiredCash,
                max_purchase_limit: maxPurchaseLimit
            });
        }
        
        response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: body
        });
        
        const data = await response.json();
        
        if (response.ok) {
            hideModal('add-points-product');
            clearPointsProductForm();
            loadAdminPointsProducts();
            loadPointsProducts();
            showToast(editId ? '积分商品更新成功！' : '积分商品添加成功！');
        } else {
            showError('points-product-error', data.error);
        }
    } catch (error) {
        showError('points-product-error', '操作失败，请重试');
    }
}

async function editPointsProduct(pointProductId) {
    try {
        const products = await fetch('/api/point-products/all').then(r => r.json());
        const product = products.find(p => p.id === pointProductId);
        
        if (!product) {
            showToast('积分商品不存在');
            return;
        }
        
        document.getElementById('edit-points-product-id').value = product.id;
        
        const select = document.getElementById('points-product-select');
        select.innerHTML = `<option value="${product.product_id}" selected>${product.name} (库存: ${product.stock})</option>`;
        select.disabled = true;
        
        document.getElementById('points-required').value = product.required_points;
        document.getElementById('cash-required').value = product.required_cash || '';
        document.getElementById('max-purchase-limit').value = product.max_purchase_limit || '';
        document.getElementById('points-product-active').checked = product.is_active === 1;
        document.getElementById('add-points-product-title').textContent = '编辑积分商品';
        
        showModal('add-points-product');
    } catch (error) {
        console.error('Edit points product error:', error);
        showToast('加载积分商品信息失败');
    }
}

async function togglePointsProductStatus(pointProductId, currentStatus) {
    try {
        const response = await fetch(`/api/point-products/${pointProductId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                is_active: !currentStatus
            })
        });
        
        if (response.ok) {
            loadAdminPointsProducts();
            loadPointsProducts();
            showToast(currentStatus ? '已下架' : '已上架');
        } else {
            const data = await response.json();
            showToast(data.error || '操作失败');
        }
    } catch (error) {
        showToast('操作失败，请重试');
    }
}

async function deletePointsProduct(pointProductId) {
    if (!confirm('确定要删除这个积分商品配置吗？')) return;
    
    try {
        const response = await fetch(`/api/point-products/${pointProductId}`, {
            method: 'DELETE'
        });
        
        if (response.ok) {
            loadAdminPointsProducts();
            loadPointsProducts();
            showToast('已删除');
        } else {
            const data = await response.json();
            showToast(data.error || '删除失败');
        }
    } catch (error) {
        showToast('删除失败，请重试');
    }
}

function switchHistoryTab(tab) {
    currentHistoryTab = tab;
    document.querySelectorAll('.history-tabs .tab-btn').forEach(btn => btn.classList.remove('active'));
    
    const tabs = document.querySelectorAll('.history-tabs .tab-btn');
    if (tab === 'transactions') {
        tabs[0].classList.add('active');
    } else {
        tabs[1].classList.add('active');
    }
    
    document.getElementById('history-transactions').style.display = tab === 'transactions' ? 'block' : 'none';
    document.getElementById('history-exchange').style.display = tab === 'exchange' ? 'block' : 'none';
}

async function loadPointsHistory() {
    if (!currentUser) return;
    
    try {
        const accountResponse = await fetch('/api/points/account');
        if (accountResponse.ok) {
            const account = await accountResponse.json();
            document.getElementById('total-points-summary').textContent = account.total_points;
            document.getElementById('used-points-summary').textContent = account.used_points;
            document.getElementById('available-points-summary').textContent = account.available_points;
        }
        
        const response = await fetch('/api/points/transactions');
        if (response.ok) {
            const transactions = await response.json();
            renderTransactions(transactions);
        }
    } catch (error) {
        console.error('Load points history error:', error);
    }
}

function renderTransactions(transactions) {
    const container = document.getElementById('transactions-list');
    
    if (transactions.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">📊</div>
                <p>暂无积分明细</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = transactions.map(t => {
        const isEarn = t.type === 'earn';
        const pointsDisplay = isEarn ? `+${t.points}` : `-${t.points}`;
        
        return `
            <div class="history-item">
                <div class="history-icon ${isEarn ? 'earn' : 'spend'}">
                    ${isEarn ? '+' : '-'}
                </div>
                <div class="history-info">
                    <h4>${t.description || (isEarn ? '获得积分' : '消耗积分')}</h4>
                    <p class="history-time">${new Date(t.created_at).toLocaleString('zh-CN')}</p>
                    ${t.expires_at ? `<p class="history-expire">有效期至: ${new Date(t.expires_at).toLocaleDateString('zh-CN')}</p>` : ''}
                </div>
                <div class="history-points ${isEarn ? 'earn' : 'spend'}">
                    ${pointsDisplay}
                </div>
            </div>
        `;
    }).join('');
}

async function loadExchangeRecords() {
    if (!currentUser) return;
    
    try {
        const response = await fetch('/api/points/exchange-records');
        if (response.ok) {
            const records = await response.json();
            renderExchangeRecords(records);
        }
    } catch (error) {
        console.error('Load exchange records error:', error);
    }
}

function renderExchangeRecords(records) {
    const container = document.getElementById('exchange-records-list');
    
    if (records.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="icon">🎁</div>
                <p>暂无兑换记录</p>
            </div>
        `;
        return;
    }
    
    container.innerHTML = records.map(record => `
        <div class="history-item exchange-item">
            <img src="${record.product_image || 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 60 60%22><rect fill=%22%23f0f0f0%22 width=%2260%22 height=%2260%22/></svg>'}" 
                 alt="${record.product_name}" class="exchange-image">
            <div class="history-info">
                <h4>${record.product_name}</h4>
                <p class="history-time">兑换时间: ${new Date(record.created_at).toLocaleString('zh-CN')}</p>
                <p class="exchange-details">
                    消耗积分: <strong>${record.points_used}</strong>
                    ${record.cash_paid > 0 ? ` | 支付现金: <strong>¥${record.cash_paid.toFixed(2)}</strong>` : ''}
                    ${record.quantity > 1 ? ` | 数量: <strong>${record.quantity}件</strong>` : ''}
                </p>
                ${record.order_id ? `<p class="order-ref">订单号: #${record.order_id}</p>` : ''}
            </div>
            <div class="exchange-status">
                <span class="status-badge ${record.order_status === 'paid' ? 'status-paid' : 'status-unpaid'}">
                    ${record.order_status === 'paid' ? '已完成' : '处理中'}
                </span>
            </div>
        </div>
    `).join('');
}
