import React, { useState, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts';
import { fetchStudents } from '../../services/dataService';
import { Card } from '../ui';

const COLORS = { male: '#7c3aed', female: '#f97316' };

interface LevelData {
  level: string;
  male: number;
  female: number;
  total: number;
}

const StudentLevelWidget: React.FC = () => {
  const [data, setData] = useState<LevelData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const students = await fetchStudents();
        const levels = [100, 200, 300, 400];
        const levelData: LevelData[] = levels.map(lvl => {
          const atLevel = students.filter(s => s.level === lvl);
          return {
            level: `Level ${lvl}`,
            male: atLevel.filter(s => s.sex === 'MALE').length,
            female: atLevel.filter(s => s.sex === 'FEMALE').length,
            total: atLevel.length,
          };
        });
        setData(levelData);
      } catch (e) {
        console.error('Failed to load student level data', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return (
    <Card padding="md">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-slate-800 dark:text-white">Students by Level</h3>
        <div className="flex items-center gap-3 text-[10px]">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLORS.male }} />
            <span className="text-slate-500">Male</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLORS.female }} />
            <span className="text-slate-500">Female</span>
          </span>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-48">
          <i className="fa-solid fa-spinner fa-spin text-slate-300 text-xl"></i>
        </div>
      ) : (
        <div className="h-52 min-h-52 min-w-0 w-full overflow-hidden">
          <ResponsiveContainer width="100%" height={208} minWidth={1}>
            <BarChart data={data} barGap={2} barSize={20}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="level"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                width={30}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: 12,
                  border: 'none',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                  fontSize: 12,
                }}
              />
              <Bar dataKey="male" name="Male" fill={COLORS.male} radius={[4, 4, 0, 0]} />
              <Bar dataKey="female" name="Female" fill={COLORS.female} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
};

export default StudentLevelWidget;
