import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calculateDistance, calculateRiskLevel } from '@/lib/scout-data-filters';

export interface TargetsRequest {
  earthquakeId: string;
  maxDistance?: number;
  minHouseValue?: number;
  requireUninsured?: boolean;
  requireHomeowner?: boolean;
  excludeDoNotCall?: boolean;
  limit?: number;
}

export interface Target {
  person: {
    first_name: string;
    last_name: string;
    email: string;
    city: string;
    state: string;
    house_value: number;
    has_insurance: boolean;
  };
  earthquake: {
    id: string;
    time: number | null;
    latitude: number | null;
    longitude: number | null;
    mag: number | null;
    place: string | null;
    depth_km: number | null;
    url: string | null;
  };
  distance_km: number;
  risk_level: string;
}

export interface TargetsResponse {
  targets: Target[];
  summary: {
    total_targets: number;
    high_risk_targets: number;
    medium_risk_targets: number;
    low_risk_targets: number;
    criteria: {
      earthquakeId: string;
      maxDistance: number;
      minHouseValue: number;
      requireUninsured: boolean;
      requireHomeowner: boolean;
      excludeDoNotCall: boolean;
      limit: number;
    };
  };
}

export async function POST(request: NextRequest) {
  try {
    const body: TargetsRequest = await request.json();
    
    const {
      earthquakeId,
      maxDistance = 100,
      minHouseValue = 500000,
      requireUninsured = true,
      requireHomeowner = true,
      excludeDoNotCall = true,
      limit = 50
    } = body;

    if (!earthquakeId) {
      return NextResponse.json(
        { error: 'earthquakeId is required' },
        { status: 400 }
      );
    }

    // Get the earthquake data
    let earthquake = await prisma.earthquake.findUnique({
      where: { id: earthquakeId }
    });

    // If earthquake not found in database, provide helpful error message
    if (!earthquake) {
      return NextResponse.json(
        { error: 'Earthquake not found in database. Please select an earthquake region from the map first to ensure the earthquake data is available.' },
        { status: 404 }
      );
    }

    if (!earthquake.latitude || !earthquake.longitude) {
      return NextResponse.json(
        { error: 'Earthquake location data is incomplete' },
        { status: 400 }
      );
    }

    // Build where conditions for Person query
    const whereConditions: any = {
      latitude: {
        gte: earthquake.latitude - (maxDistance / 111), // Rough conversion: 1 degree ≈ 111km
        lte: earthquake.latitude + (maxDistance / 111)
      },
      longitude: {
        gte: earthquake.longitude - (maxDistance / 111),
        lte: earthquake.longitude + (maxDistance / 111)
      },
      houseValue: {
        gte: minHouseValue
      }
    };

    if (requireUninsured) {
      whereConditions.hasInsurance = false;
    }

    // Query people with Scout data
    const people = await prisma.person.findMany({
      where: whereConditions,
      include: {
        scoutData: true
      },
      take: limit * 2 // Get more than needed for filtering
    });

    // Filter and transform results
    const targets: Target[] = [];
    
    for (const person of people) {
      const scoutData = person.scoutData;
      
      // Apply Scout-data specific filters
      if (requireHomeowner && scoutData?.homeownercd !== 'H') continue;
      if (excludeDoNotCall && scoutData?.dnc === 'Y') continue;
      
      // Calculate actual distance
      const distance = calculateDistance(
        earthquake.latitude,
        earthquake.longitude,
        person.latitude,
        person.longitude
      );
      
      if (distance <= maxDistance) {
        const riskLevel = calculateRiskLevel(
          distance,
          earthquake.magnitude || 0,
          person.houseValue
        );
        
        const target: Target = {
          person: {
            first_name: person.firstName,
            last_name: person.lastName,
            email: person.email,
            city: person.city,
            state: person.state,
            house_value: person.houseValue,
            has_insurance: person.hasInsurance
          },
          earthquake: {
            id: earthquake.id,
            time: earthquake.time ? Number(earthquake.time) : null,
            latitude: earthquake.latitude,
            longitude: earthquake.longitude,
            mag: earthquake.magnitude,
            place: earthquake.place,
            depth_km: earthquake.depth,
            url: earthquake.url
          },
          distance_km: Math.round(distance * 10) / 10, // Round to 1 decimal
          risk_level: riskLevel
        };
        
        targets.push(target);
      }
      
      if (targets.length >= limit) break;
    }

    // Sort by distance and house value (prioritize closer, higher value homes)
    targets.sort((a, b) => {
      // Primary sort: distance (closer first)
      if (Math.abs(a.distance_km - b.distance_km) > 5) {
        return a.distance_km - b.distance_km;
      }
      
      // Secondary sort: house value (higher first)
      return b.person.house_value - a.person.house_value;
    });

    // Calculate summary statistics
    const riskCounts = targets.reduce(
      (acc, target) => {
        acc[target.risk_level as keyof typeof acc]++;
        return acc;
      },
      { high: 0, medium: 0, low: 0 }
    );

    const response: TargetsResponse = {
      targets,
      summary: {
        total_targets: targets.length,
        high_risk_targets: riskCounts.high,
        medium_risk_targets: riskCounts.medium,
        low_risk_targets: riskCounts.low,
        criteria: {
          earthquakeId,
          maxDistance,
          minHouseValue,
          requireUninsured,
          requireHomeowner,
          excludeDoNotCall,
          limit
        }
      }
    };

    return NextResponse.json(response);

  } catch (error) {
    console.error('Targets API error:', error);
    return NextResponse.json(
      { 
        error: 'Failed to find targets', 
        details: error instanceof Error ? error.message : 'Unknown error' 
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    message: 'Use POST method to find campaign targets',
    example: {
      earthquakeId: "earthquake-id",
      maxDistance: 100,
      minHouseValue: 500000,
      requireUninsured: true,
      requireHomeowner: true,
      excludeDoNotCall: true,
      limit: 50
    }
  });
}
