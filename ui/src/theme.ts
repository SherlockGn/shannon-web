import { createTheme, type MantineColorsTuple } from '@mantine/core'


const neutral: MantineColorsTuple = [
    '#fafafa',
    '#f4f4f5',
    '#e9e9eb',
    '#dcdcdf',
    '#b4b4b8',
    '#8e8e93',
    '#6b6b70',
    '#48484c',
    '#2a2a2d',
    '#171719'
]

export const theme = createTheme({
    primaryColor: 'neutral',
    primaryShade: { light: 9, dark: 0 },

    colors: { neutral },

    white: '#ffffff',
    black: '#171719',

    activeClassName: '',

    defaultRadius: 'lg',
    radius: { xs: '6px', sm: '10px', md: '14px', lg: '18px', xl: '24px' },

    fontFamily: 'var(--shannon-font, ) "Segoe UI", Inter, system-ui, sans-serif',
    fontFamilyMonospace:
        'var(--shannon-code-font, ) "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace',

    lineHeights: { sm: '1.55', md: '1.65', lg: '1.7' },

    headings: {
        fontWeight: '500',
        sizes: {
            h1: { fontSize: '1.75rem', lineHeight: '1.3' },
            h2: { fontSize: '1.1rem' }
        }
    }
})
