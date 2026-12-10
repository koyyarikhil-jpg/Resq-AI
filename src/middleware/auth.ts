import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { roles, users } from '../db/schema.ts';

export type AppRole =
  | 'Administrator'
  | 'Emergency Coordinator'
  | 'Warehouse Manager'
  | 'Logistics Operator'
  | 'Rescue Personnel'
  | 'Volunteer'
  | 'Regular User';

export interface DbUserRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  department: string;
  role: AppRole;
  status: string;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserRecord;
}

const DEFAULT_ROLES = [
  {
    name: 'Administrator',
    description: 'Full platform access, user & role administration, agent configuration, and critical dispatch approval.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'disasters:manage',
      'requests:manage',
      'requests:approve',
      'inventory:manage',
      'warehouses:manage',
      'vehicles:manage',
      'deliveries:manage',
      'routes:approve',
      'agents:run',
      'rescue:manage',
      'users:manage',
      'settings:manage',
    ]),
  },
  {
    name: 'Emergency Coordinator',
    description: 'Coordinate relief operations, manage emergency requests, assign rescue teams, trigger AI swarm plans, and approve dispatches.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'disasters:manage',
      'requests:manage',
      'requests:approve',
      'inventory:view',
      'vehicles:assign',
      'deliveries:manage',
      'routes:approve',
      'agents:run',
      'rescue:manage',
    ]),
  },
  {
    name: 'Warehouse Manager',
    description: 'Manage warehouse locations, update stock levels, monitor shortages, and audit inventory transactions.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'inventory:manage',
      'warehouses:manage',
      'requests:view',
      'deliveries:view',
    ]),
  },
  {
    name: 'Logistics Operator',
    description: 'Monitor fleet vehicles, execute route tracking, and update live delivery statuses.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'vehicles:manage',
      'deliveries:manage',
      'routes:view',
      'disasters:view',
    ]),
  },
  {
    name: 'Rescue Personnel',
    description: 'Field search & rescue squads: view assigned emergencies, update rescue task progress, and report field status.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'disasters:view',
      'requests:view',
      'rescue:update',
      'shelters:view',
    ]),
  },
  {
    name: 'Volunteer',
    description: 'Registered disaster volunteers supporting shelter operations, relief packing, and field incident reporting.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'requests:report',
      'shelters:view',
      'rescue:view',
    ]),
  },
  {
    name: 'Regular User',
    description: 'Community members able to submit verified emergency reports, upload evidence, and track incident progress.',
    permissionsJson: JSON.stringify([
      'dashboard:view',
      'requests:report',
      'disasters:view',
      'shelters:view',
    ]),
  },
];

async function ensureRolesAndSyncUser(decoded: DecodedIdToken): Promise<DbUserRecord> {
  for (const r of DEFAULT_ROLES) {
    await db
      .insert(roles)
      .values(r)
      .onConflictDoNothing({ target: roles.name });
  }

  const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
  if (existing.length > 0) {
    const u = existing[0];
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      fullName: u.fullName,
      department: u.department,
      role: u.role as AppRole,
      status: u.status,
    };
  }

  const countRows = await db.select({ count: sql<number>`count(*)::int` }).from(users);
  const totalUsers = countRows[0]?.count ?? 0;
  const assignedRole: AppRole = totalUsers === 0 ? 'Administrator' : 'Emergency Coordinator';
  const roleRow = await db.select().from(roles).where(eq(roles.name, assignedRole)).limit(1);
  const email = decoded.email ?? `${decoded.uid}@resq.local`;
  const fullName =
    typeof decoded.name === 'string' && decoded.name.trim().length > 0
      ? decoded.name
      : email.split('@')[0];

  const inserted = await db
    .insert(users)
    .values({
      uid: decoded.uid,
      email,
      fullName,
      department: assignedRole === 'Administrator' ? 'Central Command' : 'Relief Operations',
      roleId: roleRow[0]?.id ?? null,
      role: assignedRole,
      status: 'Active',
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email, updatedAt: new Date() },
    })
    .returning();

  const u = inserted[0];
  return {
    id: u.id,
    uid: u.uid,
    email: u.email,
    fullName: u.fullName,
    department: u.department,
    role: u.role as AppRole,
    status: u.status,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty authentication token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    req.dbUser = await ensureRolesAndSyncUser(decoded);
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const requireRole = (allowedRoles: AppRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (req.dbUser.status !== 'Active') {
      res.status(403).json({ error: 'Account is suspended or inactive' });
      return;
    }
    if (!allowedRoles.includes(req.dbUser.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}. Current role: ${req.dbUser.role}.`,
      });
      return;
    }
    next();
  };
};
