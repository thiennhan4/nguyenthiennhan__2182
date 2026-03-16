var express = require("express");
var router = express.Router();
let mongoose = require('mongoose');
let { checkLogin } = require('../utils/authHandler');
let cartModel = require('../schemas/carts');
let inventoryModel = require('../schemas/inventories');
let productModel = require('../schemas/products');
let reservationModel = require('../schemas/reservations');

router.get('/', checkLogin, async function (req, res, next) {
    try {
        let list = await reservationModel.find({ user: req.userId });
        res.send(list);
    } catch (error) {
        res.status(400).send({ message: error.message });
    }
});

router.get('/:id', checkLogin, async function (req, res, next) {
    try {
        let reservation = await reservationModel.findOne({ _id: req.params.id, user: req.userId });
        if (!reservation) {
            return res.status(404).send({ message: "Not found" });
        }
        res.send(reservation);
    } catch (error) {
        res.status(400).send({ message: error.message });
    }
});

router.post('/reserveACart', checkLogin, async function (req, res, next) {
    let session = await mongoose.startSession();
    session.startTransaction();
    try {
        let cart = await cartModel.findOne({ user: req.userId }).session(session);
        if (!cart || cart.cartItems.length === 0) {
            throw new Error("Cart is empty");
        }

        let reservationItems = [];
        let totalAmount = 0;

        for (let item of cart.cartItems) {
            let productDoc = await productModel.findById(item.product).session(session);
            if (!productDoc) throw new Error("Product not found");

            let inventoryDoc = await inventoryModel.findOne({ product: item.product }).session(session);
            if (!inventoryDoc || (inventoryDoc.stock - inventoryDoc.reserved) < item.quantity) {
                throw new Error("Not enough stock for product: " + productDoc.title);
            }

            inventoryDoc.reserved += item.quantity;
            await inventoryDoc.save({ session });

            let subtotal = productDoc.price * item.quantity;
            totalAmount += subtotal;

            reservationItems.push({
                product: productDoc._id,
                quantity: item.quantity,
                title: productDoc.title,
                price: productDoc.price,
                subtotal: subtotal
            });
        }

        let expiredIn = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
        let reservation = new reservationModel({
            user: req.userId,
            items: reservationItems,
            amount: totalAmount,
            expiredIn: expiredIn
        });
        await reservation.save({ session });

        cart.cartItems = [];
        await cart.save({ session });

        await session.commitTransaction();
        res.send(reservation);
    } catch (error) {
        await session.abortTransaction();
        res.status(400).send({ message: error.message });
    } finally {
        session.endSession();
    }
});

router.post('/reserveItems', checkLogin, async function (req, res, next) {
    let listItems = req.body.items || req.body;
    if (!Array.isArray(listItems) || listItems.length === 0) {
        return res.status(400).send({ message: "Invalid request body" });
    }

    let session = await mongoose.startSession();
    session.startTransaction();
    try {
        let reservationItems = [];
        let totalAmount = 0;

        for (let item of listItems) {
            let productDoc = await productModel.findById(item.product).session(session);
            if (!productDoc) throw new Error("Product not found");

            let inventoryDoc = await inventoryModel.findOne({ product: item.product }).session(session);
            if (!inventoryDoc || (inventoryDoc.stock - inventoryDoc.reserved) < item.quantity) {
                throw new Error("Not enough stock for product: " + productDoc.title);
            }

            inventoryDoc.reserved += item.quantity;
            await inventoryDoc.save({ session });

            let subtotal = productDoc.price * item.quantity;
            totalAmount += subtotal;

            reservationItems.push({
                product: productDoc._id,
                quantity: item.quantity,
                title: productDoc.title,
                price: productDoc.price,
                subtotal: subtotal
            });
        }

        let expiredIn = new Date(Date.now() + 60 * 60 * 1000);
        let reservation = new reservationModel({
            user: req.userId,
            items: reservationItems,
            amount: totalAmount,
            expiredIn: expiredIn
        });
        await reservation.save({ session });

        await session.commitTransaction();
        res.send(reservation);
    } catch (error) {
        await session.abortTransaction();
        res.status(400).send({ message: error.message });
    } finally {
        session.endSession();
    }
});

router.post('/cancelReserve/:id', checkLogin, async function (req, res, next) {
    try {
        let reservation = await reservationModel.findOne({ _id: req.params.id, user: req.userId });
        if (!reservation) {
            return res.status(404).send({ message: "Reservation not found" });
        }

        if (reservation.status !== 'actived') {
            return res.status(400).send({ message: "Only actived reservations can be cancelled" });
        }

        for (let item of reservation.items) {
            let inventoryDoc = await inventoryModel.findOne({ product: item.product });
            if (inventoryDoc) {
                inventoryDoc.reserved -= item.quantity;
                if (inventoryDoc.reserved < 0) inventoryDoc.reserved = 0;
                await inventoryDoc.save();
            }
        }

        reservation.status = 'cancelled';
        await reservation.save();
        res.send(reservation);
    } catch (error) {
        res.status(400).send({ message: error.message });
    }
});

module.exports = router;
