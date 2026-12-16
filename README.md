# Elshadai Business Suite

elshadai manager

1. User Registration

When a business creates an account, they provide:

Required

 Business name

 Owner's full name

 Phone number

 Password

 Country (Rwanda or Burundi)

Optional

 Email address

The phone number becomes the primary way to contact the owner if there's a system issue or for account recovery.

2. Language Selection

The owner chooses their preferred language when they first use the app and can change it later.

Supported languages:

 English

 French

 Kinyarwanda

 Kiswahili

Every button, menu, report, and notification should automatically appear in the selected language.

3. Currency

The app automatically uses the country's currency based on the selected country.

 Rwanda → RWF

 Burundi → BIF

You can also allow the owner to change the currency later if needed.

4. Dashboard

After logging in, the owner sees:

 Today's sales

 Today's profit

 Today's expenses

 Current inventory value

 Low-stock products

 Best-selling products

 Recent transactions

5. Inventory

Three ways to add products.

Option 1 — AI Camera

Take a picture of a product.

The app tries to recognize:

 Product name

 Brand

 Size

 Category

The owner confirms or edits the information before saving.

Option 2 — Barcode Scanner

Scan the barcode.

If the product exists in your database, the app fills in the product information automatically.

The owner enters:

 Quantity

 Buying price

 Selling price

Option 3 — Manual Entry

The owner enters:

 Product name

 Category

 Photo (optional)

 Buying price

 Selling price

 Quantity

 Unit (piece, kg, liter, bottle, carton, etc.)

 Minimum stock level

6. Sales

The cashier or owner:

 Selects the product

 Enters the quantity sold

 Confirms the sale

The system automatically:

 Reduces inventory

 Calculates profit

 Updates reports

 Updates the dashboard

7. Expenses

Record business expenses such as:

 Rent

 Electricity

 Water

 Salaries

 Transport

 Other expenses

These are included in profit calculations.

8. Reports

Generate reports for:

 Daily

 Weekly

 Monthly

 Yearly

Including:

 Sales

 Expenses

 Profit

 Inventory status

9. Notifications

The system alerts the owner when:

 Stock is running low.

 A product is out of stock.

 Inventory reaches the minimum stock level.

1. Transaction History ⭐⭐⭐⭐⭐

Every action should be saved.

Example:

 Sold 2 bottles of Fanta

 Added 24 bottles of Coca-Cola

 Recorded 10,000 RWF transport expense

 Updated the price of sugar

This lets the owner review what happened during the day.

2. Product Search ⭐⭐⭐⭐⭐

As the inventory grows, scrolling becomes frustrating.

Add:

 Search by product name

 Search by barcode

 Filter by category

This makes the app much faster to use.

3. Product Categories ⭐⭐⭐⭐☆

Instead of one long product list, organize products into categories.

Examples:

 Beverages

 Dairy

 Snacks

 Cleaning Products

 Fruits & Vegetables

 Cooking Oil

This improves inventory management and reporting.

4. Stock Adjustment ⭐⭐⭐⭐⭐

Sometimes inventory changes for reasons other than sales.

For example:

 A bottle breaks.

 Milk expires.

 Products are stolen.

 The owner counts stock and finds a mistake.

The owner should be able to adjust inventory and record the reason.

Example:

Removed 2 bottles of juice — Reason: Damaged.

5. Backup & Restore ⭐⭐⭐⭐⭐

This is one of the most important features.

If the owner's phone is lost or replaced, they shouldn't lose all their business data.

At minimum, back up data to the cloud whenever the device has internet.

6. Export Reports ⭐⭐⭐⭐☆

Allow reports to be exported as:

 PDF

 Excel (later)

Many owners like printing or sharing reports.

7. Profit Margin ⭐⭐⭐⭐☆

Besides showing profit, show the profit percentage.

Example:

Bought:
700 RWF

Sold:
1,000 RWF

Profit:
300 RWF

Margin:
30%

This helps owners understand which products are most profitable.

8. Home Dashboard Charts ⭐⭐⭐☆

A simple chart showing sales or profit over the last 7 or 30 days can help owners quickly see trends. Keep it simple for Version 1.

9. First-Time Setup Wizard ⭐⭐⭐⭐⭐

When a new user opens the app for the first time:

 Create account

 Choose language

 Choose country

 Add first product

 Record first sale

This makes onboarding much easier.

10. Offline Mode ⭐⭐⭐⭐⭐

This is especially valuable in Rwanda and Burundi, where internet access may not always be reliable.

The app should continue working without internet and automatically sync data when a connection returns.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://elshadai-connect.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/34d7257a-2d56-4a74-9fab-42c0d8e89cd6).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
