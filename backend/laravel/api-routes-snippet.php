<?php

use App\Http\Controllers\Api\RelaySyncController;
use Illuminate\Support\Facades\Route;

// Add this route to routes/api.php. The /api prefix is supplied by Laravel.
Route::middleware(['auth:sanctum', 'throttle:60,1'])
    ->post('/v1/relay/sync', RelaySyncController::class);
