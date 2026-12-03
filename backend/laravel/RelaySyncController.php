<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Carbon;

/**
 * PELAGOS RELAY v1 synchronization endpoint.
 * Copy this controller into app/Http/Controllers/Api in a Laravel application.
 */
class RelaySyncController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $data = $request->validate([
            'node_id' => ['required', 'string', 'max:40'],
            'island_id' => ['required', 'in:western,central,eastern'],
            'emergency_reports' => ['sometimes', 'array', 'max:300'],
            'emergency_reports.*.id' => ['required', 'uuid'],
            'emergency_reports.*.islandId' => ['required', 'in:western,central,eastern'],
            'emergency_reports.*.category' => ['required', 'in:MEDICAL,FIRE,FOOD_WATER,MISSING_PERSON,NATURAL_DISASTER,OTHER'],
            'emergency_reports.*.priority' => ['required', 'in:CRITICAL,HIGH,MEDIUM,LOW'],
            'emergency_reports.*.title' => ['required', 'string', 'max:90'],
            'emergency_reports.*.description' => ['nullable', 'string', 'max:700'],
            'emergency_reports.*.reporter' => ['nullable', 'string', 'max:60'],
            'emergency_reports.*.status' => ['required', 'in:OPEN,ACKNOWLEDGED,RESOLVED'],
            'emergency_reports.*.createdAt' => ['required', 'date'],
            'emergency_reports.*.updatedAt' => ['required', 'date'],
            'emergency_reports.*.sourceNodeId' => ['nullable', 'string', 'max:40'],
            'route_reports' => ['sometimes', 'array', 'max:500'],
            'route_reports.*.id' => ['required', 'uuid'],
            'route_reports.*.routeId' => ['required', 'in:west-central,central-east,west-east,east-south'],
            'route_reports.*.status' => ['required', 'in:OPEN,CAUTION,CLOSED'],
            'route_reports.*.notes' => ['nullable', 'string', 'max:300'],
            'route_reports.*.reportedBy' => ['required', 'string', 'max:60'],
            'route_reports.*.originIsland' => ['required', 'in:western,central,eastern'],
            'route_reports.*.reportedAt' => ['required', 'date'],
            'route_reports.*.sourceNodeId' => ['nullable', 'string', 'max:40'],
        ]);

        $acceptedEmergencyIds = [];
        foreach ($data['emergency_reports'] ?? [] as $report) {
            DB::table('relay_emergency_reports')->insertOrIgnore([
                'id' => $report['id'],
                'island_id' => $report['islandId'],
                'category' => $report['category'],
                'priority' => $report['priority'],
                'title' => $report['title'],
                'description' => $report['description'] ?? '',
                'reporter' => $report['reporter'] ?? null,
                'status' => $report['status'],
                'source_node_id' => $report['sourceNodeId'] ?? $data['node_id'],
                'event_created_at' => Carbon::parse($report['createdAt'])->utc()->format('Y-m-d H:i:s'),
                'event_updated_at' => Carbon::parse($report['updatedAt'])->utc()->format('Y-m-d H:i:s'),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            // Existing IDs are also accepted: insertOrIgnore makes retries idempotent.
            $acceptedEmergencyIds[] = $report['id'];
        }

        $acceptedRouteIds = [];
        foreach ($data['route_reports'] ?? [] as $report) {
            DB::table('relay_route_reports')->insertOrIgnore([
                'id' => $report['id'],
                'route_id' => $report['routeId'],
                'status' => $report['status'],
                'notes' => $report['notes'] ?? '',
                'reported_by' => $report['reportedBy'],
                'origin_island' => $report['originIsland'],
                'source_node_id' => $report['sourceNodeId'] ?? $data['node_id'],
                'reported_at' => Carbon::parse($report['reportedAt'])->utc()->format('Y-m-d H:i:s'),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $acceptedRouteIds[] = $report['id'];
        }

        // Prototype sync returns the most recent records to every authenticated node.
        // A production deployment should add cursor-based pagination and island-level access rules.
        $emergencies = DB::table('relay_emergency_reports')
            ->orderByDesc('event_created_at')->limit(500)->get()
            ->map(fn ($row) => [
                'id' => $row->id,
                'islandId' => $row->island_id,
                'category' => $row->category,
                'priority' => $row->priority,
                'title' => $row->title,
                'description' => $row->description,
                'reporter' => $row->reporter,
                'status' => $row->status,
                'createdAt' => Carbon::parse($row->event_created_at, 'UTC')->toIso8601String(),
                'updatedAt' => Carbon::parse($row->event_updated_at, 'UTC')->toIso8601String(),
                'sourceNodeId' => $row->source_node_id,
                'syncState' => 'SYNCED',
            ])->values();

        $routeReports = DB::table('relay_route_reports')
            ->orderByDesc('reported_at')->limit(1000)->get()
            ->map(fn ($row) => [
                'id' => $row->id,
                'routeId' => $row->route_id,
                'status' => $row->status,
                'notes' => $row->notes,
                'reportedBy' => $row->reported_by,
                'originIsland' => $row->origin_island,
                'reportedAt' => Carbon::parse($row->reported_at, 'UTC')->toIso8601String(),
                'sourceNodeId' => $row->source_node_id,
                'syncState' => 'SYNCED',
            ])->values();

        return response()->json([
            'ok' => true,
            'node_id' => $data['node_id'],
            'accepted_emergency_ids' => $acceptedEmergencyIds,
            'accepted_route_ids' => $acceptedRouteIds,
            'emergency_reports' => $emergencies,
            'route_reports' => $routeReports,
            'server_time' => now()->toIso8601String(),
        ]);
    }
}
