const express = require("express");
const app = express();
const fetch = require("node-fetch"); // If on Node v18+, you can use global fetch
const path = require("path");

app.use(express.json());
app.use(express.static("public"));

/* ==========================================================
   SIMPLE IN-MEMORY DATABASE
   ========================================================== */
let employees = [];
let orders = [];
let inventory = [
  { name: "Burger", stock: 20, price: 5 },
  { name: "Pizza", stock: 15, price: 8 },
  { name: "Fries", stock: 30, price: 3 },
  { name: "Cola", stock: 25, price: 2 },
  { name: "Juice", stock: 25, price: 3 }
];

/* ==========================================================
   EMPLOYEE CHECK-IN / CHECK-OUT
   ========================================================== */
app.post("/api/employee/checkin", (req, res) => {
  const { name } = req.body;
  const time = new Date().toLocaleTimeString();
  employees.push({ name, time, status: "Checked In" });
  res.json({ success: true });
});

app.post("/api/employee/checkout", (req, res) => {
  const { name } = req.body;
  const emp = employees.find((e) => e.name === name && e.status === "Checked In");
  if (emp) emp.status = "Checked Out";
  res.json({ success: true });
});

app.get("/api/employees", (req, res) => res.json(employees));

/* ==========================================================
   CUSTOMER ORDERING
   ========================================================== */
app.get("/api/menu", (req, res) => res.json(inventory));

app.post("/api/order", (req, res) => {
  const { table, items, type } = req.body;
  const time = new Date().toLocaleTimeString();

  items.forEach((i) => {
    const inv = inventory.find((p) => p.name === i.name);
    if (inv) inv.stock -= i.quantity;
  });

  const newOrders = items.map((i) => ({
    table,
    item: i.name,
    quantity: i.quantity,
    time,
    status: "Pending",
    type
  }));

  orders.push(...newOrders);
  res.json({ success: true });
});

/* ==========================================================
   KITCHEN & WAITER PORTALS
   ========================================================== */
app.get("/api/orders/kitchen", (req, res) => {
  res.json(orders.filter((o) => ["Burger", "Pizza", "Fries"].includes(o.item)));
});

app.get("/api/orders/waiter", (req, res) => {
  res.json(orders.filter((o) => ["Cola", "Juice"].includes(o.item)));
});

app.post("/api/order/update", (req, res) => {
  const { item, status } = req.body;
  const order = orders.find((o) => o.item === item && o.status !== "Done");
  if (order) order.status = status;
  res.json({ success: true });
});

/* ==========================================================
   MANAGER DASHBOARD
   ========================================================== */
app.get("/api/summary", (req, res) => {
  const totalSales = orders.filter(o => o.status === "Done").length;
  const totalEmployees = employees.filter(e => e.status === "Checked In").length;
  res.json({ totalSales, totalEmployees, inventory });
});

/* ==========================================================
   FLUTTERWAVE PAYMENT INTEGRATION
   ========================================================== */
const FLW_SECRET_KEY = process.env.FLW_SECRET_KEY;
const FLW_REDIRECT_URL =
  process.env.FLW_REDIRECT_URL || "https://your-project-name.glitch.me/payment-success";

app.post("/api/create-payment", async (req, res) => {
  try {
    const { table, items } = req.body;
    const amount = items.reduce((s, it) => s + it.price * it.quantity, 0);
    const tx_ref = `resto_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const payload = {
      tx_ref,
      amount: amount.toString(),
      currency: "USD",
      redirect_url: FLW_REDIRECT_URL,
      customer: {
        email: req.body.email || "guest@example.com",
        name: req.body.name || "Guest"
      },
      meta: { table, items },
      customizations: {
        title: "Delicious Restaurant",
        description: `Order for table ${table}`
      }
    };

    const resp = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${FLW_SECRET_KEY}`
      },
      body: JSON.stringify(payload)
    });

    const data = await resp.json();

    if (data && data.status === "success" && data.data && data.data.link) {
      orders.push({
        table,
        item: "Total Order",
        quantity: 1,
        time: new Date().toLocaleTimeString(),
        status: "Awaiting Payment",
        tx_ref,
        amount
      });
      res.json({ success: true, checkout_url: data.data.link, tx_ref });
    } else {
      res.json({ success: false, error: data });
    }
  } catch (err) {
    console.error(err);
    res.json({ success: false, error: err.message });
  }
});

app.post("/api/flutterwave-webhook", express.json(), (req, res) => {
  const secret = process.env.FLW_WEBHOOK_HASH || "";
  const signature = req.headers["verif-hash"];

  if (secret) {
    if (!signature || signature !== secret) {
      console.warn("Invalid webhook signature");
      return res.status(400).send("Invalid signature");
    }
  }

  const event = req.body;
  if (
    event.event === "charge.completed" ||
    (event.data && event.data.status === "successful")
  ) {
    const tx_ref = event.data.tx_ref || event.data.txRef || "";
    const order = orders.find((o) => o.tx_ref === tx_ref);
    if (order) order.status = "Paid";
    console.log("Payment completed for tx_ref:", tx_ref);
  }

  res.status(200).send("ok");
});

/* ==========================================================
   START SERVER
   ========================================================== */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ Server running on port ${PORT}`));
