<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('relay_emergency_reports', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('island_id', 20)->index();
            $table->string('category', 30);
            $table->string('priority', 15)->index();
            $table->string('title', 90);
            $table->text('description')->nullable();
            $table->string('reporter', 60)->nullable();
            $table->string('status', 20)->default('OPEN')->index();
            $table->string('source_node_id', 40)->nullable()->index();
            $table->timestamp('event_created_at')->index();
            $table->timestamp('event_updated_at');
            $table->timestamps();
        });

        Schema::create('relay_route_reports', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('route_id', 30)->index();
            $table->string('status', 15)->index();
            $table->string('notes', 300)->nullable();
            $table->string('reported_by', 60);
            $table->string('origin_island', 20)->index();
            $table->string('source_node_id', 40)->nullable()->index();
            $table->timestamp('reported_at')->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('relay_route_reports');
        Schema::dropIfExists('relay_emergency_reports');
    }
};
