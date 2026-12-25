## 2.2.0 - 2026-12-25

- Staff: new page. Your team, their latest work, and one table with who can do what
- Staff: pick a job (Seller, Stock keeper, Manager) and the switches set themselves
- Staff: after adding someone, their login is ready to copy and send
- Home and Staff: cleaner on phones, with full-width sections and the same spacing everywhere
- Home: the blue box around the waiting orders is now white
- Security: other websites can no longer show StockLink inside their own page
- Security: the staff page no longer writes new passwords to the browser's console

## 2.1.0 - 2026-12-24

- Home: new page. Today's sales and profit, what needs restocking and why, orders waiting, staff, stock changes and stock by category
- Home: add received stock or set the exact count without leaving the page, with an Undo
- Home: mark an order as sold from the page
- Home: works on phones, with short animations when something changes
- Products: links from Home open the list already filtered (low and sold out, or one category)

## 1.7.1 - 2026-10-14

- Sidebar: no longer flickers or goes blank when moving between pages
- Sidebar: moving between pages now fades smoothly, and the highlight glides to the new page instead of jumping
- Sidebar: shows straight away after signing in instead of starting empty, and shows placeholder rows while it loads in a new tab
- Sidebar: lock icons no longer disappear after the page loads
- Sidebar: your name, role and store logo no longer blink on each page
- Sidebar: the expired-subscription banner no longer pushes the sidebar down after the page appears
- Auth: logging out now also clears the cached subscription and sidebar, so the next account never sees the previous one's plan


## 1.7.0 - 2026-10-12

- Products: redesigned the page with a cleaner toolbar, table, status badges and pagination
- Products: on phones and tablets, products now show as cards (one per row on phones, two on tablets) instead of a table you had to swipe sideways
- Products: on phones, filter menus open full width under the toolbar so they no longer run off the screen
- Products: Edit, Archive and Delete now have text labels on phones and tablets
- Products: in Select mode on phones, each card has its own checkbox and selected cards are outlined
- Products: products with missing specifications now have a red edge
- Products: fixed product names, brands, categories and options being able to inject HTML into the products table and filter menus


## 1.6.0 - 2026-10-04

- Auth: new accounts must now verify their email before they can log in
- Auth: after signing up, a verification email is sent; clicking its link verifies your email and signs you in
- Auth: you can request a new verification email if the first one doesn't arrive
- Auth: signing in with an unverified email is now blocked
- Auth: signing in with Google now counts as a verified email


## 1.5.2 - 2026-10-01

- Styling : Fixed mobile rule for the toast , as it's taking full width 


## 1.5.1 - 2026-09-30

- Styling: Changed the styling of the toast container , and changed it's position

## 1.5.0 - 2026-09-30

- Settings: you can now link your Google account to your StockLink account from the Settings page
- Settings: you can now unlink your Google account; you'll be asked to confirm with Google first
- Settings: a confirmation window now appears before you unlink your Google account
- Settings: saving your store profile now shows a clear message if something goes wrong
- Auth: now staffs can link their accounts with google , and sign in using it 

## 1.4.0 - 2026-09-30

- Auth: you can now sign in or sign up with your Google account
- Auth: if you already have a StockLink account with the same email, signing in with Google connects to it automatically

## 1.3.3 - 2026-09-29

- Dashboard: charts and the activity log now show a helpful message instead of an empty graph when there's no data yet
- Orders: the sales chart now explains whether you have no orders yet or orders that aren't sold yet

## 1.3.2 - 2026-09-29

- Auth: fixed staff login being blocked by subscription and tier middleware before the staff session was established

## 1.3.1 - 2026-09-29

- Onboarding: choosing "Import my products" now takes you to the full Excel importer instead of a simplified upload box
- Onboarding: a short guide now walks you through importing your first file
- Onboarding: choosing "Add a product" now takes you to the full add products page instead of the simplified box
- Onboarding: a short guide now walks you through adding your first product

## 1.3.0 - 2026-09-28

- Auth: users can now create their own StockLink account through signup
- Onboarding: new users are now guided through the initial StockLink setup flow after signup
- Onboarding: users can choose how they want to get started — import products, add products manually, or explore StockLink
- Onboarding: added the initial UI for inventory importing and manual product setup

## 1.2.1 - 2026-09-26

- Assistant: order proposals now show the products, quantities and prices before you approve them

## 1.2.0 - 2026-09-25

- Assistant: you can now create orders directly through the assistant
- Assistant: order creation supports adding products, customer details, and order information

## 1.1.0 - 2026-09-21

- Assistant: when you ask about one product, it now shows a card with its photo and an "Edit product" link
- Assistant: when several products match, their names are links that open each product in edit mode
- Assistant: inventory searches (low stock, out of stock, price filters) now show product links too
- Assistant: product cards and links are kept in the chat history, so they're still there after you refresh
- Assistant: product lookups send less data to the AI, which makes them lighter on usage

## 1.0.0 - 2026-09-20

- First release
