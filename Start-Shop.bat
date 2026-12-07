@echo off
title Sundaram Shop - Inventory & Price Tracker
echo ========================================================
echo       Starting Sundaram Shop Manager...
echo ========================================================
echo.
echo Opening website in your default browser at http://localhost:5000
echo (Please keep this window open while using the website)
echo.

start "" http://localhost:5000
node server/index.js
pause
